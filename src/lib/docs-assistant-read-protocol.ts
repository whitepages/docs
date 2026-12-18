import { z } from "zod";
import { parseEvent, type AssistantEvent } from "./docs-assistant";
import {
  READ_RESULT_BYTES,
  ReadLocationSchema,
  ReadResultSchema,
  utf8Bytes,
} from "./docs-assistant-read-contract";

export const READ_TOOL_NAME = "read_current_query_request_and_response";
export const READ_PROTOCOL_SCOPE = "api-docs-assistant";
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
export const ReadApprovalSchema = z.enum(["reject", "ask", "auto_accept"]);
export const ReadAdvertisementsSchema = z
  .array(
    z
      .strictObject({
        name: z.literal(READ_TOOL_NAME),
        approval: ReadApprovalSchema,
      })
      .readonly(),
  )
  .max(1)
  .readonly();
export type ReadAdvertisements = z.infer<typeof ReadAdvertisementsSchema>;
const CallSchema = z
  .strictObject({
    call_id: CallIdSchema,
    name: z.literal(READ_TOOL_NAME),
    arguments: z.strictObject({}),
    expected_page: ReadLocationSchema,
    approval: z.enum(["ask", "auto_accept"]),
  })
  .readonly();
/** Nonterminal issuance: the model continues without waiting for permission or execution. */
export const ReadHandoffSchema = z
  .strictObject({
    type: z.literal("browser_tool_request"),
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
    /* Reject below without reflecting content. */
  }
  context.addIssue({ code: "custom", message: "Invalid Read result envelope" });
});
const identities = {
  request_id: IdentitySchema,
  conversation_id: IdentitySchema,
  browser_flow_id: IdentitySchema,
  cursor: IdentitySchema,
};
/** A later input, never a replacement result for the original acknowledged tool call. */
export const ReadSubmissionSchema = z
  .strictObject({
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
      .max(1)
      .refine((results) =>
        uniqueCallIds(results.map((result) => result.call_id)),
      )
      .readonly(),
    actual_page: ReadLocationSchema,
    browser_tools: ReadAdvertisementsSchema,
  })
  .refine((value) => utf8Bytes(JSON.stringify(value)) <= READ_REQUEST_BYTES)
  .readonly();
export type ReadSubmission = z.infer<typeof ReadSubmissionSchema>;
export const ReadAcknowledgmentSchema = z
  .strictObject({
    type: z.literal("browser_results_accepted"),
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
export const ReadIssuedAcknowledgmentSchema = z
  .strictObject({
    type: z.literal("browser_operation_issued"),
    operation: ReadHandoffSchema,
    call_id: CallIdSchema,
    status: z.enum(["approval_requested", "execution_issued"]),
    message: z.string().min(1).max(512),
  })
  .refine((value) =>
    value.operation.calls.some(
      (call) =>
        call.call_id === value.call_id &&
        (call.approval === "auto_accept"
          ? value.status === "execution_issued"
          : value.status === "approval_requested"),
    ),
  )
  .readonly();
export async function readDeliveryId(
  cursor: string,
  call: string,
): Promise<string> {
  const namespace = IdentitySchema.parse(cursor).replaceAll("-", "");
  const prefix = Array.from({ length: 16 }, (_, index) =>
    Number.parseInt(namespace.slice(index * 2, index * 2 + 2), 16),
  );
  const bytes = new Uint8Array([
    ...prefix,
    ...new TextEncoder().encode(`read-result:${CallIdSchema.parse(call)}`),
  ]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  const hex = Array.from(hash.slice(0, 16), (value, index) =>
    (index === 6 ? (value & 15) | 80 : index === 8 ? (value & 63) | 128 : value)
      .toString(16)
      .padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function parseReadEvent(
  value: unknown,
): AssistantEvent | ReadHandoff | ReadAcknowledgment {
  const type = z.object({ type: z.string() }).parse(value).type;
  if (type === "browser_tool_request") return ReadHandoffSchema.parse(value);
  if (type === "browser_results_accepted")
    return ReadAcknowledgmentSchema.parse(value);
  return parseEvent(value);
}
