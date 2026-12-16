import {
  ReadResultSchema,
  serializeReadResult,
} from "./docs-assistant-read-contract";
import {
  ReadAcknowledgmentSchema,
  ReadSubmissionSchema,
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
  readonly uuid: () => string;
  readonly location: () => {
    expected_page_url: string;
    path: string;
    doc_id: string | null;
  };
  readonly permission: () => Promise<ReadDecision>;
  readonly capture: () => string;
  readonly stage: (submission: ReadSubmission) => Promise<unknown>;
}
function terminal(
  outcome: "denied" | "expired_navigation" | "unsupported" | "failed",
  reason:
    | "permission_denied"
    | "page_changed"
    | "unsupported_page"
    | "invalid_snapshot",
): string {
  return serializeReadResult({ version: 1, outcome, page: null, reason });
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
    revision: expired ? state.revision + 1 : state.revision,
    expires_at: expired ? null : state.expires_at,
    receipts: Object.fromEntries(
      Object.entries(state.receipts).filter(
        ([, receipt]) => Date.parse(receipt.expires_at) > now,
      ),
    ),
    continuation: expired ? null : state.continuation,
  };
}
export async function revokeRead(
  journal: ReadJournal,
  key: string,
): Promise<void> {
  await journal.transact(key, (state) => ({
    ...state,
    allow: false,
    revision: state.revision + 1,
  }));
}
async function digest(value: string): Promise<string> {
  const result = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(result), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export async function acknowledgeReadReceipt(
  engine: ReadEngine,
  handoff: ReadHandoff,
  key: string,
  call: string,
): Promise<void> {
  const id = receiptKey(handoff, call);
  const state = await engine.journal.transact(key, (state) =>
    pruneReadJournal(state, engine.now()),
  );
  const receipt = state.receipts[id];
  if (!receipt || receipt.state === "in_flight")
    throw new Error("Read execution is uncertain; settle without rereading");
  if (receipt.state === "acked") return;
  if (receipt.result === null) throw new Error("Read receipt is incomplete");
  const submission = ReadSubmissionSchema.parse({
    phase: "stage",
    request_id: receipt.stage_id,
    conversation_id: handoff.conversation_id,
    browser_flow_id: handoff.browser_flow_id,
    cursor: handoff.cursor,
    results: [{ call_id: call, result: receipt.result }],
  });
  if (engine.signal?.aborted) throw new Error("Read page disconnected");
  const ack = ReadAcknowledgmentSchema.parse(await engine.stage(submission));
  if (
    ack.request_id !== receipt.stage_id ||
    ack.conversation_id !== handoff.conversation_id ||
    ack.cursor !== handoff.cursor ||
    ack.browser_flow_id !== handoff.browser_flow_id ||
    ack.accepted.length !== 1 ||
    ack.accepted[0].call_id !== call ||
    ack.accepted[0].result_sha256 !== (await digest(receipt.result))
  )
    throw new Error("Read acknowledgment mismatch");
  await engine.journal.transact(key, (current) => ({
    ...current,
    receipts: {
      ...current.receipts,
      [id]: { ...receipt, state: "acked", result: null },
    },
  }));
}

async function executeCall(
  engine: ReadEngine,
  handoff: ReadHandoff,
  call: ReadHandoff["calls"][number],
  key: string,
): Promise<void> {
  const id = receiptKey(handoff, call.call_id);
  const state = await engine.journal.transact(key, (state) =>
    pruneReadJournal(state, engine.now()),
  );
  if (state.receipts[id]) {
    await acknowledgeReadReceipt(engine, handoff, key, call.call_id);
    return;
  }
  if (!engine.live)
    throw new Error(
      "Recovered calls cannot invoke Read; settle or start a new conversation",
    );
  const matches = () =>
    engine.location().expected_page_url ===
    call.expected_page.expected_page_url;
  const decision = !matches()
    ? "deny"
    : state.allow
      ? "conversation"
      : await engine.permission();
  if (engine.signal?.aborted) throw new Error("Read page disconnected");
  const stageId = engine.uuid();
  await engine.journal.transact(key, (current) => {
    if (current.receipts[id]) throw new Error("Read call is already reserved");
    if (current.revision !== state.revision)
      throw new Error("Read permission was revoked");
    return {
      ...current,
      allow: decision === "conversation" || current.allow,
      expires_at: handoff.expires_at,
      receipts: {
        ...current.receipts,
        [id]: {
          state: "in_flight",
          result: null,
          stage_id: stageId,
          expires_at: handoff.expires_at,
          epoch: engine.epoch,
        },
      },
    };
  });
  const checked = await engine.journal.transact(key, (current) => current);
  if (engine.signal?.aborted) throw new Error("Read page disconnected");
  let result: string;
  if (!matches()) result = terminal("expired_navigation", "page_changed");
  else if (decision === "deny" || checked.revision !== state.revision)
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
  await acknowledgeReadReceipt(engine, handoff, key, call.call_id);
}

export async function executeReadHandoff(
  engine: ReadEngine,
  handoff: ReadHandoff,
): Promise<ReadSubmission> {
  if (Date.parse(handoff.expires_at) <= engine.now())
    throw new Error("Read conversation expired");
  const key = journalKey(engine.gateway, handoff.conversation_id);
  for (const call of handoff.calls)
    await executeCall(engine, handoff, call, key);
  return prepareReadContinuation(engine, handoff);
}
export async function prepareReadContinuation(
  engine: ReadEngine,
  handoff: Pick<ReadHandoff, "conversation_id" | "browser_flow_id" | "cursor">,
): Promise<ReadSubmission> {
  const key = journalKey(engine.gateway, handoff.conversation_id);
  const updated = await engine.journal.transact(key, (state) => ({
    ...state,
    continuation:
      state.continuation?.phase === "continue" &&
      state.continuation.cursor === handoff.cursor
        ? state.continuation
        : ReadSubmissionSchema.parse({
            phase: "continue",
            request_id: engine.uuid(),
            conversation_id: handoff.conversation_id,
            browser_flow_id: handoff.browser_flow_id,
            cursor: handoff.cursor,
            actual_page: engine.location(),
          }),
  }));
  if (!updated.continuation)
    throw new Error("Read continuation did not commit");
  return updated.continuation;
}
export async function finishReadBatch(
  journal: ReadJournal,
  key: string,
  cursor: string,
): Promise<void> {
  await journal.transact(key, (state) => ({
    ...state,
    continuation:
      state.continuation?.cursor === cursor ? null : state.continuation,
    receipts: Object.fromEntries(
      Object.entries(state.receipts).filter(([id]) => {
        const tuple: unknown = JSON.parse(id);
        return !Array.isArray(tuple) || tuple[1] !== cursor;
      }),
    ),
  }));
}
