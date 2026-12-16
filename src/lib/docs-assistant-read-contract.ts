import { z } from "zod";
import { RootPathSchema } from "./docs-assistant-links";

export const READ_RESULT_BYTES = 16_384;
export const READ_BODY_BYTES = 65_536;
export const READ_MAX_DEPTH = 16;
export const READ_MAX_NODES = 1_024;

export function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export const ReadOperationSchema = z.enum([
  "get_phone_by_number_v2",
  "search_person_by_name_phone_or_address_v2",
]);
export type ReadOperation = z.infer<typeof ReadOperationSchema>;

export const ReadLocationSchema = z
  .strictObject({
    expected_page_url: z
      .url()
      .max(4096)
      .refine((value) => {
        const address = new URL(value);
        return (
          (address.protocol === "https:" ||
            (address.protocol === "http:" &&
              ["localhost", "127.0.0.1"].includes(address.hostname))) &&
          !address.username &&
          !address.password &&
          !address.search &&
          !address.hash &&
          value === address.origin + address.pathname &&
          utf8Bytes(value) <= 4096
        );
      }),
    path: RootPathSchema.refine(
      (value) => utf8Bytes(value) <= 2048 && value.isWellFormed(),
    ),
    doc_id: z
      .string()
      .max(256)
      .refine((value) => utf8Bytes(value) <= 256 && value.isWellFormed())
      .nullable(),
  })
  .refine((page) => new URL(page.expected_page_url).pathname === page.path);
export const ReadPageSchema = ReadLocationSchema.safeExtend({
  operation_id: ReadOperationSchema,
}).readonly();
export type ReadPage = z.infer<typeof ReadPageSchema>;

export const ReadOmissionSchema = z.enum([
  "credential_field",
  "sensitive_marker",
  "url_field",
  "unknown_field",
  "unsupported_type",
  "invalid_json",
  "body_too_large",
  "projection_mismatch",
  "error_detail",
]);
export type ReadOmission = z.infer<typeof ReadOmissionSchema>;

const FailureReasonSchema = z.enum([
  "snapshot_too_large",
  "storage_unavailable",
  "invalid_snapshot",
  "unsupported_page",
  "permission_denied",
  "page_changed",
  "uncertain_execution",
]);
const ExecutedSchema = z
  .strictObject({
    version: z.literal(1),
    outcome: z.literal("executed"),
    page: ReadPageSchema,
    markdown: z.string().refine((value) => value.isWellFormed()),
    omissions: z.array(ReadOmissionSchema).max(9).readonly(),
  })
  .readonly();
const NotExecutedSchema = z
  .strictObject({
    version: z.literal(1),
    outcome: z.enum([
      "denied",
      "expired_navigation",
      "unsupported",
      "failed",
      "execution_unknown",
    ]),
    page: ReadPageSchema.nullable(),
    reason: FailureReasonSchema,
  })
  .readonly();

export const ReadResultSchema = z
  .discriminatedUnion("outcome", [ExecutedSchema, NotExecutedSchema])
  .refine((value) => utf8Bytes(JSON.stringify(value)) <= READ_RESULT_BYTES);
export type ReadResult = z.infer<typeof ReadResultSchema>;

export function serializeReadResult(value: ReadResult): string {
  return JSON.stringify(ReadResultSchema.parse(value));
}
