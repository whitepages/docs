import { serializeReadResult } from "./docs-assistant-read-contract";
import {
  acknowledgeReadReceipt,
  pruneReadJournal,
  type ReadEngine,
} from "./docs-assistant-read-engine";
import { journalKey, receiptKey } from "./docs-assistant-read-journal";
import {
  readDeliveryId,
  type ReadHandoff,
} from "./docs-assistant-read-protocol";

/** Explicit settlement records uncertainty; it never invokes the page getter or replaces saved data. */
export async function settleReadWithoutInvocation(
  engine: ReadEngine,
  operation: ReadHandoff,
): Promise<void> {
  if (Date.parse(operation.expires_at) <= engine.now())
    throw new Error("Read conversation expired");
  const key = journalKey(engine.gateway, operation.conversation_id);
  for (const call of operation.calls) {
    const id = receiptKey(operation, call.call_id);
    const deliveryId = await readDeliveryId(operation.cursor, call.call_id);
    await engine.journal.transact(key, (current) => {
      const state = pruneReadJournal(current, engine.now());
      const saved = state.receipts[id];
      if (saved && saved.state !== "in_flight") return state;
      return {
        ...state,
        expires_at: operation.expires_at,
        receipts: {
          ...state.receipts,
          [id]: {
            state: "completed",
            result: serializeReadResult({
              version: 1,
              outcome: "execution_unknown",
              page: null,
              reason: "uncertain_execution",
            }),
            submission: null,
            delivery_id: deliveryId,
            operation,
            expires_at: operation.expires_at,
            epoch: engine.epoch,
          },
        },
      };
    });
    await acknowledgeReadReceipt(engine, operation, key, call.call_id);
  }
}
