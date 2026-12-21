import {
  ReadResultSchema,
  serializeReadResult,
} from "./docs-assistant-read-contract";
import {
  READ_TOOL_NAME,
  ReadAcknowledgmentSchema,
  ReadSubmissionSchema,
  readDeliveryId,
  type ReadAdvertisements,
  type ReadHandoff,
  type ReadSubmission,
} from "./docs-assistant-read-protocol";
import {
  type ReadJournal,
  type ReadJournalState,
  journalKey,
  receiptKey,
} from "./docs-assistant-read-journal";
export type ReadDecision = "deny" | "once" | "conversation";
export interface ReadEngine {
  readonly journal: ReadJournal;
  readonly gateway: string;
  readonly epoch: string;
  readonly live: boolean;
  readonly signal?: AbortSignal;
  readonly now: () => number;
  readonly location: () => {
    expected_page_url: string;
    path: string;
    doc_id: string | null;
  };
  readonly permission: () => Promise<ReadDecision>;
  readonly capture: () => string;
  readonly ready?: () => Promise<void>;
  readonly stage: (submission: ReadSubmission) => Promise<unknown>;
}
export function liveReadOperation(
  operation: ReadHandoff,
  initiated: ReadonlySet<string>,
  seen: ReadonlySet<string>,
): boolean {
  return (
    !seen.has(receiptKey(operation, operation.calls[0].call_id)) &&
    (initiated.has(operation.request_id) ||
      initiated.has(operation.generation_request_id))
  );
}
function terminal(
  outcome: "denied" | "expired_navigation" | "failed",
  reason: "permission_denied" | "page_changed" | "invalid_snapshot",
): string {
  return serializeReadResult({ version: 1, outcome, page: null, reason });
}
export function readAdvertisements(
  state: ReadJournalState,
): ReadAdvertisements {
  return [
    {
      name: READ_TOOL_NAME,
      approval: state.rejected ? "reject" : state.allow ? "auto_accept" : "ask",
    },
  ];
}
export function pruneReadJournal(
  state: ReadJournalState,
  now: number,
): ReadJournalState {
  const expired =
    state.expires_at !== null && Date.parse(state.expires_at) <= now;
  return {
    ...state,
    allow: expired ? false : state.allow,
    rejected: expired ? false : state.rejected,
    revision: expired ? state.revision + 1 : state.revision,
    expires_at: expired ? null : state.expires_at,
    receipts: Object.fromEntries(
      Object.entries(state.receipts).filter(
        ([, receipt]) => Date.parse(receipt.expires_at) > now,
      ),
    ),
  };
}
export function recoverReadOutbox(
  state: ReadJournalState,
  server: readonly ReadHandoff[],
  flow: string,
  now: number,
): {
  readonly operations: readonly ReadHandoff[];
  readonly deliveries: readonly ReadHandoff[];
} {
  const retained = Object.values(state.receipts).flatMap((receipt) =>
    receipt.operation ? [receipt.operation] : [],
  );
  const singles = [...server, ...retained].flatMap((operation) =>
    operation.calls.map((call) => ({ ...operation, calls: [call] })),
  );
  const unique = Object.values(
    Object.fromEntries(
      singles.map((operation) => [
        receiptKey(operation, operation.calls[0].call_id),
        operation,
      ]),
    ),
  );
  const operations = unique.filter(
    (operation) =>
      operation.browser_flow_id === flow &&
      Date.parse(operation.expires_at) > now &&
      state.receipts[receiptKey(operation, operation.calls[0].call_id)]
        ?.state !== "acked",
  );
  return {
    operations,
    deliveries: operations.filter(
      (operation) =>
        state.receipts[receiptKey(operation, operation.calls[0].call_id)]
          ?.state === "completed",
    ),
  };
}

export async function revokeRead(
  journal: ReadJournal,
  key: string,
): Promise<void> {
  await journal.transact(key, (state) => ({
    ...state,
    allow: false,
    rejected: false,
    revision: state.revision + 1,
  }));
}
async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export async function acknowledgeReadReceipt(
  engine: ReadEngine,
  operation: ReadHandoff,
  key: string,
  call: string,
): Promise<void> {
  const id = receiptKey(operation, call);
  await engine.ready?.();
  const state = await engine.journal.transact(key, (state) =>
    pruneReadJournal(state, engine.now()),
  );
  const receipt = state.receipts[id];
  if (!receipt || receipt.state === "in_flight")
    throw new Error("Read execution is uncertain; settle without rereading");
  if (receipt.state === "acked") return;
  if (receipt.result === null) throw new Error("Read receipt is incomplete");
  const submission =
    receipt.submission ??
    ReadSubmissionSchema.parse({
      request_id: receipt.delivery_id,
      conversation_id: operation.conversation_id,
      browser_flow_id: operation.browser_flow_id,
      cursor: operation.cursor,
      results: [{ call_id: call, result: receipt.result }],
      actual_page: engine.location(),
      browser_tools: readAdvertisements(state),
    });
  const prepared = await engine.journal.transact(key, (current) => {
    const saved = current.receipts[id];
    if (saved?.state === "acked") return current;
    if (
      !saved ||
      saved.state !== "completed" ||
      saved.result !== receipt.result
    )
      throw new Error("Read delivery reservation changed");
    return {
      ...current,
      receipts: { ...current.receipts, [id]: { ...saved, submission } },
    };
  });
  if (prepared.receipts[id]?.state === "acked") return;
  if (engine.signal?.aborted) throw new Error("Read page disconnected");
  const ack = ReadAcknowledgmentSchema.parse(await engine.stage(submission));
  if (
    ack.request_id !== receipt.delivery_id ||
    ack.conversation_id !== operation.conversation_id ||
    ack.browser_flow_id !== operation.browser_flow_id ||
    ack.cursor !== operation.cursor ||
    ack.accepted.length !== 1 ||
    ack.accepted[0].call_id !== call ||
    ack.accepted[0].result_sha256 !== (await digest(receipt.result))
  )
    throw new Error("Read acknowledgment mismatch");
  await engine.journal.transact(key, (current) => {
    const saved = current.receipts[id];
    if (!saved || saved.state === "acked") return current;
    if (saved.state !== "completed" || saved.result !== receipt.result)
      throw new Error("Read receipt changed before acknowledgment");
    return {
      ...current,
      receipts: {
        ...current.receipts,
        [id]: { ...saved, state: "acked", result: null, submission: null },
      },
    };
  });
}
async function executeCall(
  engine: ReadEngine,
  operation: ReadHandoff,
  call: ReadHandoff["calls"][number],
  key: string,
): Promise<void> {
  const id = receiptKey(operation, call.call_id);
  const state = await engine.journal.transact(key, (state) =>
    pruneReadJournal(state, engine.now()),
  );
  if (state.receipts[id]) {
    await acknowledgeReadReceipt(engine, operation, key, call.call_id);
    return;
  }
  if (!engine.live)
    throw new Error(
      "Recovered operations cannot capture; deliver retained data or settle explicitly",
    );
  const matches = () =>
    engine.location().expected_page_url ===
    call.expected_page.expected_page_url;
  const decision =
    state.rejected || !matches()
      ? "deny"
      : state.allow
        ? "conversation"
        : await engine.permission();
  if (engine.signal?.aborted) throw new Error("Read page disconnected");
  const deliveryId = await readDeliveryId(operation.cursor, call.call_id);
  await engine.journal.transact(key, (current) => {
    if (current.receipts[id] || current.revision !== state.revision)
      throw new Error("Read approval changed before reservation");
    return {
      ...current,
      allow: decision === "conversation" || current.allow,
      rejected: matches() && decision === "deny" ? true : current.rejected,
      expires_at: operation.expires_at,
      receipts: {
        ...current.receipts,
        [id]: {
          state: "in_flight",
          result: null,
          submission: null,
          delivery_id: deliveryId,
          operation,
          expires_at: operation.expires_at,
          epoch: engine.epoch,
        },
      },
    };
  });
  const checked = await engine.journal.transact(key, (current) => current);
  if (engine.signal?.aborted) throw new Error("Read page disconnected");
  let result: string;
  if (!matches()) result = terminal("expired_navigation", "page_changed");
  else if (
    decision === "deny" ||
    checked.revision !== state.revision ||
    checked.rejected
  )
    result = terminal("denied", "permission_denied");
  else {
    try {
      result = engine.capture();
      ReadResultSchema.parse(JSON.parse(result));
    } catch {
      result = terminal("failed", "invalid_snapshot");
    }
  }
  await engine.journal.transact(key, (current) => {
    const reserved = current.receipts[id];
    if (
      !reserved ||
      reserved.epoch !== engine.epoch ||
      reserved.state !== "in_flight"
    )
      throw new Error("Read reservation lost");
    return {
      ...current,
      receipts: {
        ...current.receipts,
        [id]: { ...reserved, state: "completed", result },
      },
    };
  });
  await acknowledgeReadReceipt(engine, operation, key, call.call_id);
}
/** Runs independently of the current model stream; only later result delivery may wait for transport availability. */
export async function executeReadHandoff(
  engine: ReadEngine,
  operation: ReadHandoff,
): Promise<void> {
  if (Date.parse(operation.expires_at) <= engine.now())
    throw new Error("Read conversation expired");
  const key = journalKey(engine.gateway, operation.conversation_id);
  for (const call of operation.calls)
    await executeCall(engine, operation, call, key);
}
