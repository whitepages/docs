import { z } from "zod";
import { parseEvent, type AssistantEvent } from "./docs-assistant";
import {
  READ_RESULT_BYTES,
  ReadLocationSchema,
  ReadResultSchema,
  utf8Bytes,
} from "./docs-assistant-read-contract";

export const READ_TOOL_NAME = "read_current_query_request_and_response";
export const READ_PROTOCOL_SCOPE = "api-docs-assistant-v2";
export const READ_REQUEST_BYTES = 1_048_576;
const IdentitySchema = z
  .uuid()
  .refine((value) => value !== "00000000-0000-0000-0000-000000000000");
const CallIdSchema = z
  .string()
  .min(1)
  .refine((value) => utf8Bytes(value) <= 256 && value.isWellFormed());
const uniqueCallIds = (values: readonly string[]): boolean =>
  new Set(values).size === values.length;
const CallSchema = z
  .strictObject({
    call_id: CallIdSchema,
    name: z.literal(READ_TOOL_NAME),
    arguments: z.strictObject({}),
    expected_page: ReadLocationSchema,
  })
  .readonly();
export const ReadHandoffSchema = z
  .strictObject({
    type: z.literal("awaiting_browser"),
    request_id: IdentitySchema,
    generation_request_id: IdentitySchema,
    conversation_id: IdentitySchema,
    browser_flow_id: IdentitySchema,
    cursor: IdentitySchema,
    expires_at: z.iso.datetime({ offset: true }),
    calls: z
      .array(CallSchema)
      .min(1)
      .max(16)
      .refine((calls) => uniqueCallIds(calls.map((call) => call.call_id)))
      .readonly(),
  })
  .readonly();
export type ReadHandoff = z.infer<typeof ReadHandoffSchema>;

const SerializedResultSchema = z.string().superRefine((value, context) => {
  if (utf8Bytes(value) > READ_RESULT_BYTES) {
    context.addIssue({
      code: "custom",
      message: "Read result exceeds byte limit",
    });
    return;
  }
  try {
    if (ReadResultSchema.safeParse(JSON.parse(value)).success) return;
  } catch {
    context.addIssue({
      code: "custom",
      message: "Invalid Read result envelope",
    });
    return;
  }
  context.addIssue({ code: "custom", message: "Invalid Read result envelope" });
});
const identities = {
  request_id: IdentitySchema,
  conversation_id: IdentitySchema,
  browser_flow_id: IdentitySchema,
  cursor: IdentitySchema,
};
export const ReadSubmissionSchema = z
  .discriminatedUnion("phase", [
    z.strictObject({
      phase: z.literal("stage"),
      ...identities,
      results: z
        .array(
          z
            .strictObject({
              call_id: CallIdSchema,
              result: SerializedResultSchema,
            })
            .readonly(),
        )
        .min(1)
        .max(16)
        .refine((results) =>
          uniqueCallIds(results.map((result) => result.call_id)),
        )
        .readonly(),
    }),
    z.strictObject({
      phase: z.literal("continue"),
      ...identities,
      actual_page: ReadLocationSchema,
    }),
    z.strictObject({
      phase: z.literal("settle_unknown"),
      ...identities,
      call_ids: z
        .array(CallIdSchema)
        .min(1)
        .max(16)
        .refine(uniqueCallIds)
        .readonly(),
    }),
  ])
  .refine((value) => utf8Bytes(JSON.stringify(value)) <= READ_REQUEST_BYTES)
  .readonly();
export type ReadSubmission = z.infer<typeof ReadSubmissionSchema>;

export const ReadAcknowledgmentSchema = z
  .strictObject({
    phase: z.literal("staged"),
    ...identities,
    accepted: z
      .array(
        z
          .strictObject({
            call_id: CallIdSchema,
            result_sha256: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .readonly(),
      )
      .min(1)
      .max(16)
      .refine((results) =>
        uniqueCallIds(results.map((result) => result.call_id)),
      )
      .readonly(),
  })
  .readonly();
export type ReadAcknowledgment = z.infer<typeof ReadAcknowledgmentSchema>;

export function parseReadEvent(value: unknown): AssistantEvent | ReadHandoff {
  const type = z.object({ type: z.string() }).parse(value).type;
  return type === "awaiting_browser"
    ? ReadHandoffSchema.parse(value)
    : parseEvent(value);
}
