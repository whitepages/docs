import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import fixture from "./docs-assistant-read.fixture.json";
import {
  emptyJournal,
  journalKey,
  receiptKey,
  type ReadJournal,
  type ReadJournalState,
} from "./docs-assistant-read-journal";
import {
  executeReadHandoff,
  finishReadBatch,
  pruneReadJournal,
  revokeRead,
  type ReadEngine,
} from "./docs-assistant-read-engine";
import { settleReadWithoutInvocation } from "./docs-assistant-read-recovery";
import {
  ReadHandoffSchema,
  type ReadSubmission,
} from "./docs-assistant-read-protocol";

class Journal implements ReadJournal {
  state = emptyJournal();
  calls = 0;
  failAt = -1;
  async transact(
    _key: string,
    update: (state: ReadJournalState) => ReadJournalState,
  ) {
    this.calls += 1;
    if (this.calls === this.failAt) throw new Error("Storage unavailable");
    const next = update(this.state);
    this.state = structuredClone(next);
    return this.state;
  }
}
function setup() {
  const journal = new Journal();
  let captures = 0;
  let permissions = 0;
  let sent = 0;
  const handoff = ReadHandoffSchema.parse(fixture.handoff);
  const submissions: ReadSubmission[] = [];
  const engine: ReadEngine = {
    journal,
    gateway: "https://docs.example.test",
    epoch: "current-document",
    live: true,
    now: () => Date.parse("2026-12-16T00:00:00Z"),
    uuid: () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++sent).padStart(12, "0")}`,
    location: () => handoff.calls[0].expected_page,
    permission: async () => {
      permissions += 1;
      return "once";
    },
    capture: () => {
      captures += 1;
      return fixture.stage.results[0].result;
    },
    stage: async (request) => {
      submissions.push(request);
      if (request.phase === "continue") throw new Error("Not staging");
      return {
        phase: "staged",
        request_id: request.request_id,
        conversation_id: request.conversation_id,
        cursor: request.cursor,
        browser_flow_id: request.browser_flow_id,
        accepted:
          request.phase === "stage"
            ? request.results.map((item) => ({
                call_id: item.call_id,
                result_sha256: createHash("sha256")
                  .update(item.result)
                  .digest("hex"),
              }))
            : request.call_ids.map((call_id) => ({
                call_id,
                result_sha256: "a".repeat(64),
              })),
      };
    },
  };
  return {
    journal,
    engine,
    handoff,
    submissions,
    captures: () => captures,
    permissions: () => permissions,
  };
}
test("approved read commits before delivery, deletes acknowledged payload and freezes continuation", async () => {
  const test = setup();
  const next = await executeReadHandoff(test.engine, test.handoff);
  expect(test.captures()).toBe(1);
  expect(test.permissions()).toBe(1);
  const receipt =
    test.journal.state.receipts[receiptKey(test.handoff, "read-call")];
  expect(receipt.state).toBe("acked");
  expect(receipt.result).toBeNull();
  const again = await executeReadHandoff(
    {
      ...test.engine,
      live: false,
      location: () => ({
        ...test.handoff.calls[0].expected_page,
        path: "/other",
        expected_page_url: "https://docs.example.test/other",
      }),
    },
    test.handoff,
  );
  expect(again).toEqual(next);
  expect(test.captures()).toBe(1);
  expect(test.permissions()).toBe(1);
});
test("lost acknowledgment retries exact bytes and request ID after reload without a getter", async () => {
  const test = setup();
  let failure = true;
  const engine: ReadEngine = {
    ...test.engine,
    stage: async (request) => {
      if (failure) {
        failure = false;
        test.submissions.push(request);
        throw new Error("ACK lost");
      }
      return test.engine.stage(request);
    },
  };
  await expect(executeReadHandoff(engine, test.handoff)).rejects.toThrow();
  expect(
    test.journal.state.receipts[receiptKey(test.handoff, "read-call")].state,
  ).toBe("completed");
  await executeReadHandoff({ ...engine, live: false }, test.handoff);
  expect(test.submissions[1]).toEqual(test.submissions[0]);
  expect(test.captures()).toBe(1);
});
test("denial and navigation during permission invoke no getter", async () => {
  const test = setup();
  await executeReadHandoff(
    { ...test.engine, permission: async () => "deny" },
    test.handoff,
  );
  expect(test.captures()).toBe(0);
  const stage = test.submissions[0];
  if (stage.phase !== "stage") throw new Error("stage");
  expect(JSON.parse(stage.results[0].result).outcome).toBe("denied");
  const other = setup();
  let changed = false;
  await executeReadHandoff(
    {
      ...other.engine,
      permission: async () => {
        changed = true;
        return "once";
      },
      location: () =>
        changed
          ? {
              ...other.handoff.calls[0].expected_page,
              expected_page_url: "https://docs.example.test/changed",
              path: "/changed",
            }
          : other.handoff.calls[0].expected_page,
    },
    other.handoff,
  );
  expect(other.captures()).toBe(0);
  const sent = other.submissions[0];
  if (sent.phase !== "stage") throw new Error("stage");
  expect(JSON.parse(sent.results[0].result).outcome).toBe("expired_navigation");
});
test("revocation racing with a prompt fails closed and conversation grants can be revoked", async () => {
  const test = setup();
  const key = journalKey(test.engine.gateway, test.handoff.conversation_id);
  await expect(
    executeReadHandoff(
      {
        ...test.engine,
        permission: async () => {
          await revokeRead(test.journal, key);
          return "once";
        },
      },
      test.handoff,
    ),
  ).rejects.toThrow();
  expect(test.captures()).toBe(0);
  const grant = setup();
  await executeReadHandoff(
    { ...grant.engine, permission: async () => "conversation" },
    grant.handoff,
  );
  expect(grant.journal.state.allow).toBe(true);
  await revokeRead(grant.journal, key);
  expect(grant.journal.state.allow).toBe(false);
});
test("failed storage before reservation or completion never causes redispatch", async () => {
  const before = setup();
  before.journal.failAt = 2;
  await expect(
    executeReadHandoff(before.engine, before.handoff),
  ).rejects.toThrow();
  expect(before.captures()).toBe(0);
  const after = setup();
  after.journal.failAt = 4;
  await expect(
    executeReadHandoff(after.engine, after.handoff),
  ).rejects.toThrow();
  expect(after.captures()).toBe(1);
  await expect(
    executeReadHandoff({ ...after.engine, live: false }, after.handoff),
  ).rejects.toThrow();
  expect(after.captures()).toBe(1);
  const next = await settleReadWithoutInvocation(
    { ...after.engine, live: false },
    after.handoff,
  );
  expect(next.phase).toBe("continue");
  expect(after.captures()).toBe(1);
});
test("recalled calls without receipts cannot acquire execution authority", async () => {
  const test = setup();
  await expect(
    executeReadHandoff({ ...test.engine, live: false }, test.handoff),
  ).rejects.toThrow();
  expect(test.captures()).toBe(0);
  expect(test.permissions()).toBe(0);
});
test("mismatched acknowledgment retains result, and explicit settlement selection survives retries", async () => {
  const test = setup();
  await expect(
    executeReadHandoff(
      {
        ...test.engine,
        stage: async () => ({
          ...fixture.acknowledgment,
          request_id: "99999999-9999-4999-8999-999999999999",
        }),
      },
      test.handoff,
    ),
  ).rejects.toThrow();
  expect(
    test.journal.state.receipts[receiptKey(test.handoff, "read-call")].result,
  ).not.toBeNull();
  const unknown = setup();
  const submissions: ReadSubmission[] = [];
  const engine: ReadEngine = {
    ...unknown.engine,
    live: false,
    stage: async (request) => {
      submissions.push(request);
      throw new Error("lost");
    },
  };
  await expect(
    settleReadWithoutInvocation(engine, unknown.handoff),
  ).rejects.toThrow();
  await expect(
    settleReadWithoutInvocation(engine, unknown.handoff),
  ).rejects.toThrow();
  expect(submissions[1]).toEqual(submissions[0]);
  expect(unknown.captures()).toBe(0);
});
test("expiry cleans snapshots and completion clears only its own batch", async () => {
  const test = setup();
  await executeReadHandoff(test.engine, test.handoff);
  const pruned = pruneReadJournal(
    test.journal.state,
    Date.parse("2030-01-01T00:00:00Z"),
  );
  expect(Object.keys(pruned.receipts)).toHaveLength(0);
  expect(pruned.allow).toBe(false);
  await finishReadBatch(
    test.journal,
    journalKey(test.engine.gateway, test.handoff.conversation_id),
    "other-cursor",
  );
  expect(test.journal.state.continuation).not.toBeNull();
  await finishReadBatch(
    test.journal,
    journalKey(test.engine.gateway, test.handoff.conversation_id),
    test.handoff.cursor,
  );
  expect(test.journal.state.continuation).toBeNull();
  expect(Object.keys(test.journal.state.receipts)).toHaveLength(0);
});
