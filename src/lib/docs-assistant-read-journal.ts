import { z } from "zod";
import {
  ReadHandoffSchema,
  ReadSubmissionSchema,
} from "./docs-assistant-read-protocol";

const ReceiptSchema = z
  .object({
    state: z.enum(["in_flight", "completed", "acked"]),
    result: z.string().nullable(),
    stage_id: z.uuid(),
    expires_at: z.string(),
    epoch: z.string(),
  })
  .readonly();
export const JournalSchema = z
  .object({
    allow: z.boolean(),
    revision: z.number().int().nonnegative(),
    expires_at: z.string().nullable(),
    receipts: z.record(z.string(), ReceiptSchema),
    continuation: ReadSubmissionSchema.nullable(),
  })
  .readonly();
export type ReadJournalState = z.infer<typeof JournalSchema>;
export interface ReadJournal {
  transact(
    key: string,
    update: (state: ReadJournalState) => ReadJournalState,
  ): Promise<ReadJournalState>;
}
export const emptyJournal = (): ReadJournalState => ({
  allow: false,
  revision: 0,
  expires_at: null,
  receipts: {},
  continuation: null,
});
export function journalKey(gateway: string, conversation: string): string {
  return JSON.stringify([new URL(gateway).origin, 2, conversation]);
}
export function receiptKey(
  handoff: Pick<
    z.infer<typeof ReadHandoffSchema>,
    "browser_flow_id" | "cursor"
  >,
  call: string,
): string {
  return JSON.stringify([handoff.browser_flow_id, handoff.cursor, call]);
}

const stores = ["grants", "receipts", "delivery"] as const;
export function browserReadJournal(): ReadJournal {
  let database: Promise<IDBDatabase> | null = null;
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("docs-assistant-read-v1", 1);
      request.onupgradeneeded = () => {
        for (const name of stores)
          if (!request.result.objectStoreNames.contains(name))
            request.result.createObjectStore(name);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("Read storage unavailable"));
      request.onblocked = () => reject(new Error("Read storage blocked"));
    });
  return {
    async transact(key, update) {
      const db = await (database ??= open());
      return new Promise((resolve, reject) => {
        const transaction = db.transaction([...stores], "readwrite");
        const requests = stores.map((name) =>
          transaction.objectStore(name).get(key),
        );
        let updated: ReadJournalState | null = null;
        const apply = () => {
          if (
            requests.some((request) => request.readyState !== "done") ||
            updated
          )
            return;
          try {
            const grant: unknown = requests[0].result;
            const receipt: unknown = requests[1].result;
            const delivery: unknown = requests[2].result;
            const state =
              grant === undefined &&
              receipt === undefined &&
              delivery === undefined
                ? emptyJournal()
                : JournalSchema.parse({
                    ...z
                      .object({
                        allow: z.boolean(),
                        revision: z.number(),
                        expires_at: z.string().nullable(),
                      })
                      .parse(grant),
                    receipts: receipt ?? {},
                    continuation: delivery ?? null,
                  });
            updated = JournalSchema.parse(update(state));
            transaction.objectStore("grants").put(
              {
                allow: updated.allow,
                revision: updated.revision,
                expires_at: updated.expires_at,
              },
              key,
            );
            transaction.objectStore("receipts").put(updated.receipts, key);
            transaction.objectStore("delivery").put(updated.continuation, key);
          } catch {
            transaction.abort();
          }
        };
        for (const request of requests) request.onsuccess = apply;
        transaction.oncomplete = () =>
          updated
            ? resolve(updated)
            : reject(new Error("Read storage did not commit"));
        transaction.onerror = transaction.onabort = () =>
          reject(new Error("Read storage transaction failed"));
      });
    },
  };
}
