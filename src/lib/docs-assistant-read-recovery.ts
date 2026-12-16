import {
  ReadAcknowledgmentSchema,
  ReadSubmissionSchema,
  type ReadHandoff,
  type ReadSubmission,
} from "./docs-assistant-read-protocol";
import { journalKey, receiptKey } from "./docs-assistant-read-journal";
import {
  acknowledgeReadReceipt,
  prepareReadContinuation,
  type ReadEngine,
} from "./docs-assistant-read-engine";

export async function settleReadWithoutInvocation(
  engine: ReadEngine,
  handoff: ReadHandoff,
): Promise<ReadSubmission> {
  if (Date.parse(handoff.expires_at) <= engine.now())
    throw new Error("Read conversation expired");
  const key = journalKey(engine.gateway, handoff.conversation_id);
  const state = await engine.journal.transact(key, (state) => state);
  const retained = handoff.calls.filter(
    (call) =>
      state.receipts[receiptKey(handoff, call.call_id)]?.state === "completed",
  );
  for (const call of retained)
    await acknowledgeReadReceipt(engine, handoff, key, call.call_id);
  const current = await engine.journal.transact(key, (state) => state);
  const ids = handoff.calls
    .filter(
      (call) =>
        current.receipts[receiptKey(handoff, call.call_id)]?.state !== "acked",
    )
    .map((call) => call.call_id);
  if (!ids.length) return prepareReadContinuation(engine, handoff);
  const prepared = await engine.journal.transact(key, (state) => ({
    ...state,
    continuation:
      state.continuation?.phase === "settle_unknown" &&
      state.continuation.cursor === handoff.cursor
        ? state.continuation
        : ReadSubmissionSchema.parse({
            phase: "settle_unknown",
            request_id: engine.uuid(),
            conversation_id: handoff.conversation_id,
            browser_flow_id: handoff.browser_flow_id,
            cursor: handoff.cursor,
            call_ids: ids,
          }),
  }));
  const request = prepared.continuation;
  if (!request || request.phase !== "settle_unknown")
    throw new Error("Recovery selection missing");
  return deliverReadSettlement(engine, request, handoff.expires_at);
}

export async function deliverReadSettlement(
  engine: ReadEngine,
  request: Extract<ReadSubmission, { phase: "settle_unknown" }>,
  expiresAt: string,
): Promise<ReadSubmission> {
  if (Date.parse(expiresAt) <= engine.now())
    throw new Error("Read conversation expired");
  const key = journalKey(engine.gateway, request.conversation_id);
  const ack = ReadAcknowledgmentSchema.parse(await engine.stage(request));
  if (
    ack.request_id !== request.request_id ||
    ack.cursor !== request.cursor ||
    ack.conversation_id !== request.conversation_id ||
    ack.browser_flow_id !== request.browser_flow_id ||
    ack.accepted.length !== request.call_ids.length ||
    !request.call_ids.every((id) =>
      ack.accepted.some((item) => item.call_id === id),
    )
  )
    throw new Error("Recovery acknowledgment mismatch");
  await engine.journal.transact(key, (state) => ({
    ...state,
    continuation: null,
    receipts: {
      ...state.receipts,
      ...Object.fromEntries(
        request.call_ids.map((id) => [
          receiptKey(request, id),
          {
            state: "acked",
            result: null,
            stage_id: request.request_id,
            epoch: engine.epoch,
            expires_at: expiresAt,
          },
        ]),
      ),
    },
  }));
  return prepareReadContinuation(engine, request);
}
