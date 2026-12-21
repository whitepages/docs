import { expect, test } from "bun:test";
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
  pruneReadJournal,
  recoverReadOutbox,
  liveReadOperation,
  readAdvertisements,
  revokeRead,
  type ReadDecision,
  type ReadEngine,
} from "./docs-assistant-read-engine";
import { settleReadWithoutInvocation } from "./docs-assistant-read-recovery";
import {
  ReadHandoffSchema,
  type ReadSubmission,
} from "./docs-assistant-read-protocol";

const operation = ReadHandoffSchema.parse(fixture.operation);
const gateway = "https://chat.example.test";
const key = journalKey(gateway, operation.conversation_id);
const receipt = receiptKey(operation, "read-call");
function setup() {
  let state: ReadJournalState = emptyJournal();
  let captures = 0;
  let permissions = 0;
  let decision: ReadDecision = "once";
  let posts: ReadSubmission[] = [];
  let fail = false;
  let badAck = false;
  const journal: ReadJournal = {
    async transact(_key, update) {
      const next = update(state);
      state = next;
      return state;
    },
  };
  const engine: ReadEngine = {
    journal,
    gateway,
    epoch: "original",
    live: true,
    now: () => Date.parse("2026-12-17T00:00:00Z"),
    location: () => operation.calls[0].expected_page,
    permission: async () => {
      permissions++;
      return decision;
    },
    capture: () => {
      expect(state.receipts[receipt]?.state).toBe("in_flight");
      captures++;
      return fixture.delivery.results[0].result;
    },
    stage: async (input) => {
      const delivered = receiptKey(input, input.results[0].call_id);
      expect(state.receipts[delivered]?.state).toBe("completed");
      expect(state.receipts[delivered]?.submission).not.toBeNull();
      posts = [...posts, input];
      if (fail) throw new Error("lost acknowledgment");
      const bytes = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(input.results[0].result),
      );
      const sha = Array.from(new Uint8Array(bytes), (value) =>
        value.toString(16).padStart(2, "0"),
      ).join("");
      return {
        type: "browser_results_accepted",
        request_id: input.request_id,
        conversation_id: input.conversation_id,
        browser_flow_id: input.browser_flow_id,
        cursor: input.cursor,
        accepted: [
          {
            call_id: input.results[0].call_id,
            result_sha256: badAck ? "0".repeat(64) : sha,
          },
        ],
      };
    },
  };
  return {
    engine,
    journal,
    get state() {
      return state;
    },
    get captures() {
      return captures;
    },
    get permissions() {
      return permissions;
    },
    get posts() {
      return posts;
    },
    decision(value: ReadDecision) {
      decision = value;
    },
    fail(value: boolean) {
      fail = value;
    },
    badAck(value: boolean) {
      badAck = value;
    },
  };
}
test("capture commits before later delivery and acknowledgment immediately removes retained payload", async () => {
  const item = setup();
  await executeReadHandoff(item.engine, operation);
  expect(item.captures).toBe(1);
  expect(item.permissions).toBe(1);
  expect(item.posts).toHaveLength(1);
  expect(item.state.receipts[receipt]).toMatchObject({
    state: "acked",
    result: null,
    submission: null,
  });
  expect(item.posts[0].request_id).toBe(fixture.delivery.request_id);
  await executeReadHandoff(item.engine, operation);
  expect(item.captures).toBe(1);
  expect(item.posts).toHaveLength(1);
});
test("receipt eviction or replay cannot create fresh execution authority in the same document", () => {
  const initiated = new Set([operation.request_id]);
  expect(liveReadOperation(operation, initiated, new Set())).toBe(true);
  expect(liveReadOperation(operation, initiated, new Set([receipt]))).toBe(
    false,
  );
  expect(liveReadOperation(operation, new Set(), new Set())).toBe(false);
});
test("permission and capture do not wait for the model; only later input delivery waits", async () => {
  const item = setup();
  const model = Promise.withResolvers<void>();
  const running = executeReadHandoff(
    { ...item.engine, ready: () => model.promise },
    operation,
  );
  for (
    let index = 0;
    index < 100 && item.state.receipts[receipt]?.state !== "completed";
    index++
  )
    await new Promise((resolve) => setTimeout(resolve, 1));
  expect(item.captures).toBe(1);
  expect(item.state.receipts[receipt]?.result).toBe(
    fixture.delivery.results[0].result,
  );
  expect(item.posts).toHaveLength(0);
  model.resolve();
  await running;
  expect(item.posts).toHaveLength(1);
});
test("denial omits future model advertisement and never captures", async () => {
  const item = setup();
  item.decision("deny");
  await executeReadHandoff(item.engine, operation);
  expect(item.captures).toBe(0);
  expect(readAdvertisements(item.state)[0].approval).toBe("reject");
  expect(JSON.parse(item.posts[0].results[0].result).outcome).toBe("denied");
  await revokeRead(item.journal, key);
  expect(readAdvertisements(item.state)[0].approval).toBe("ask");
});
test("issuance marked auto-accept is not permission: current browser state still wins", async () => {
  const item = setup();
  item.decision("deny");
  const auto = ReadHandoffSchema.parse({
    ...fixture.operation,
    calls: [{ ...fixture.operation.calls[0], approval: "auto_accept" }],
  });
  await executeReadHandoff(item.engine, auto);
  expect(item.permissions).toBe(1);
  expect(item.captures).toBe(0);
});
test("conversation grant advertises auto-accept and revoke stops subsequent capture", async () => {
  const item = setup();
  item.decision("conversation");
  await executeReadHandoff(item.engine, operation);
  expect(readAdvertisements(item.state)[0].approval).toBe("auto_accept");
  await revokeRead(item.journal, key);
  item.decision("deny");
  const next = ReadHandoffSchema.parse({
    ...fixture.operation,
    cursor: crypto.randomUUID(),
  });
  await executeReadHandoff(item.engine, next);
  expect(item.captures).toBe(1);
  expect(item.permissions).toBe(2);
});
test("navigation before permission and after permission both expire without capture", async () => {
  const before = setup();
  await executeReadHandoff(
    {
      ...before.engine,
      location: () => ({
        ...fixture.delivery.actual_page,
        expected_page_url: "https://docs.example.test/docs/other",
        path: "/docs/other",
      }),
    },
    operation,
  );
  expect(before.permissions).toBe(0);
  expect(before.captures).toBe(0);
  expect(JSON.parse(before.posts[0].results[0].result).outcome).toBe(
    "expired_navigation",
  );
  const after = setup();
  let moved = false;
  await executeReadHandoff(
    {
      ...after.engine,
      location: () => ({
        ...fixture.delivery.actual_page,
        expected_page_url: moved
          ? "https://docs.example.test/docs/other"
          : fixture.delivery.actual_page.expected_page_url,
        path: moved ? "/docs/other" : fixture.delivery.actual_page.path,
      }),
      permission: async () => {
        moved = true;
        return "once";
      },
    },
    operation,
  );
  expect(after.captures).toBe(0);
});
test("revocation racing a prompt fails before invocation", async () => {
  const item = setup();
  await expect(
    executeReadHandoff(
      {
        ...item.engine,
        permission: async () => {
          await revokeRead(item.journal, key);
          return "once";
        },
      },
      operation,
    ),
  ).rejects.toThrow();
  expect(item.captures).toBe(0);
  expect(item.posts).toHaveLength(0);
});
test("lost ack retains exact result and full later input across reload and changed page/permissions", async () => {
  const item = setup();
  item.fail(true);
  await expect(executeReadHandoff(item.engine, operation)).rejects.toThrow();
  const bytes = JSON.stringify(item.posts[0]);
  expect(item.state.receipts[receipt]?.result).not.toBeNull();
  await revokeRead(item.journal, key);
  item.fail(false);
  await executeReadHandoff(
    {
      ...item.engine,
      live: false,
      epoch: "reload",
      location: () => ({
        ...fixture.delivery.actual_page,
        path: "/docs/new",
        expected_page_url: "https://docs.example.test/docs/new",
      }),
      capture: () => {
        throw new Error("must not capture");
      },
    },
    operation,
  );
  expect(JSON.stringify(item.posts[1])).toBe(bytes);
  expect(item.captures).toBe(1);
  expect(item.state.receipts[receipt]?.result).toBeNull();
});
test("reload recovers retained delivery even when the server already accepted and hides the operation", async () => {
  const item = setup();
  item.fail(true);
  await expect(executeReadHandoff(item.engine, operation)).rejects.toThrow();
  const recovered = recoverReadOutbox(
    item.state,
    [],
    operation.browser_flow_id,
    item.engine.now(),
  );
  expect(recovered.deliveries).toHaveLength(1);
  expect(recovered.operations).toHaveLength(1);
  expect(
    recoverReadOutbox(item.state, [], crypto.randomUUID(), item.engine.now())
      .operations,
  ).toHaveLength(0);
  item.fail(false);
  await executeReadHandoff(
    { ...item.engine, live: false, epoch: "reload" },
    recovered.deliveries[0],
  );
  expect(item.captures).toBe(1);
  expect(
    recoverReadOutbox(
      item.state,
      [operation],
      operation.browser_flow_id,
      item.engine.now(),
    ).operations,
  ).toHaveLength(0);
});
test("wrong digest does not remove approved data", async () => {
  const item = setup();
  item.badAck(true);
  await expect(executeReadHandoff(item.engine, operation)).rejects.toThrow();
  expect(item.state.receipts[receipt]?.result).not.toBeNull();
});
test("a reload never captures missing or uncertain work; explicit settlement returns unknown", async () => {
  const item = setup();
  await expect(
    executeReadHandoff({ ...item.engine, live: false }, operation),
  ).rejects.toThrow();
  expect(item.captures).toBe(0);
  await settleReadWithoutInvocation({ ...item.engine, live: false }, operation);
  expect(item.captures).toBe(0);
  expect(JSON.parse(item.posts[0].results[0].result).outcome).toBe(
    "execution_unknown",
  );
});
test("interruption after reservation leaves uncertainty, never an automatically replayable read", async () => {
  const item = setup();
  const abort = new AbortController();
  const original = item.journal.transact;
  const journal: ReadJournal = {
    async transact(key, update) {
      const state = await original(key, update);
      if (state.receipts[receipt]?.state === "in_flight") abort.abort();
      return state;
    },
  };
  await expect(
    executeReadHandoff(
      { ...item.engine, journal, signal: abort.signal },
      operation,
    ),
  ).rejects.toThrow();
  expect(item.captures).toBe(0);
  expect(item.state.receipts[receipt]?.state).toBe("in_flight");
  await expect(
    executeReadHandoff({ ...item.engine, live: false }, operation),
  ).rejects.toThrow();
  await settleReadWithoutInvocation({ ...item.engine, live: false }, operation);
  expect(item.captures).toBe(0);
});
test("expired work is pruned and grants cannot extend snapshot retention", async () => {
  const item = setup();
  item.fail(true);
  await expect(executeReadHandoff(item.engine, operation)).rejects.toThrow();
  const future = Date.parse("2028-01-01T00:00:00Z");
  const pruned = pruneReadJournal(
    { ...item.state, allow: true, rejected: true },
    future,
  );
  expect(pruned.receipts).toEqual({});
  expect(pruned.allow).toBe(false);
  expect(pruned.rejected).toBe(false);
  await expect(
    executeReadHandoff({ ...item.engine, now: () => future }, operation),
  ).rejects.toThrow();
  await expect(
    settleReadWithoutInvocation(
      { ...item.engine, now: () => future },
      operation,
    ),
  ).rejects.toThrow();
});
test("an aborted approval transaction cannot invoke the page getter", async () => {
  const item = setup();
  const journal: ReadJournal = {
    async transact(key, update) {
      return item.journal.transact(key, (state) => {
        const next = update(state);
        if (
          Object.values(next.receipts).some(
            (receipt) => receipt.state === "in_flight",
          )
        )
          throw new Error("synthetic commit abort");
        return next;
      });
    },
  };
  await expect(
    executeReadHandoff({ ...item.engine, journal }, operation),
  ).rejects.toThrow();
  expect(item.captures).toBe(0);
  expect(item.posts).toHaveLength(0);
  expect(item.state.receipts).toEqual({});
});
test("getter errors are a fixed failure envelope rather than raw diagnostics", async () => {
  const item = setup();
  await executeReadHandoff(
    {
      ...item.engine,
      capture: () => {
        throw new Error("Authorization: private");
      },
    },
    operation,
  );
  expect(JSON.parse(item.posts[0].results[0].result).outcome).toBe("failed");
  expect(item.posts[0].results[0].result).not.toContain("Authorization");
});
