"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  READ_TOOL_NAME,
  ReadHandoffSchema,
  type ReadAdvertisements,
  type ReadHandoff,
  type ReadSubmission,
} from "@/lib/docs-assistant-read-protocol";
import {
  browserReadJournal,
  journalKey,
  receiptKey,
  type ReadJournal,
} from "@/lib/docs-assistant-read-journal";
import {
  executeReadHandoff,
  readAdvertisements,
  revokeRead,
  pruneReadJournal,
  recoverReadOutbox,
  liveReadOperation,
  type ReadDecision,
  type ReadEngine,
} from "@/lib/docs-assistant-read-engine";
import { settleReadWithoutInvocation } from "@/lib/docs-assistant-read-recovery";
import {
  browserReadOwner,
  parseReadRecall,
  withReadOwner,
} from "@/lib/docs-assistant-read-client";
import {
  readCurrentPage,
  readPageAvailable,
} from "@/lib/docs-assistant-read-page";
import { type ReadLocation } from "@/lib/docs-assistant-read-page";
import {
  ChatbotInteraction,
  trackChatbotInteraction,
} from "@/lib/docs-assistant-analytics";

export interface ReadTransport {
  readonly ready: () => Promise<void>;
  readonly location: () => ReadLocation;
  readonly deliver: (submission: ReadSubmission) => Promise<unknown>;
  readonly recover: (target: string) => Promise<void>;
}
interface Controller {
  readonly enabled: boolean;
  readonly flow: string | null;
  readonly tools: (conversation: string | null) => Promise<ReadAdvertisements>;
  readonly connect: (transport: ReadTransport) => () => void;
  readonly begin: (request: string) => void;
  readonly receive: (operation: ReadHandoff) => void;
  readonly recalled: (value: unknown) => void;
  readonly prompt: ((decision: ReadDecision) => void) | null;
  readonly decide: (decision: ReadDecision) => void;
  readonly allowed: boolean;
  readonly rejected: boolean;
  readonly revoke: (conversation: string) => Promise<void>;
  readonly operations: readonly ReadHandoff[];
  readonly retry: (operation: ReadHandoff, settle: boolean) => void;
  readonly failure: string | null;
  readonly interrupted: string | null;
  readonly recover: () => void;
  readonly finished: () => void;
  readonly reset: () => void;
}
const Context = createContext<Controller | null>(null);
export function useBrowserRead(): Controller | null {
  return useContext(Context);
}
export function ReadToolsProvider({
  gateway,
  enabled,
  children,
}: {
  readonly gateway: string;
  readonly enabled: boolean;
  readonly children?: ReactNode;
}) {
  const [flow, setFlow] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<
    ((decision: ReadDecision) => void) | null
  >(null);
  const [allowed, setAllowed] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [operations, setOperations] = useState<readonly ReadHandoff[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [interrupted, setInterrupted] = useState<string | null>(null);
  const identity = useRef<{ flow: string; epoch: string } | null>(null);
  const journal = useRef<ReadJournal | null>(null);
  const transport = useRef<ReadTransport | null>(null);
  const lifetime = useRef<AbortController | null>(null);
  const initiated = useRef<ReadonlySet<string>>(new Set());
  const seen = useRef<ReadonlySet<string>>(new Set());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const queued = useRef<ReadonlySet<string>>(new Set());
  const pendingDecision = useRef<((decision: ReadDecision) => void) | null>(
    null,
  );
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    lifetime.current = controller;
    try {
      identity.current = browserReadOwner(gateway);
      journal.current = browserReadJournal();
      setFlow(identity.current.flow);
    } catch {
      identity.current = {
        flow: crypto.randomUUID(),
        epoch: crypto.randomUUID(),
      };
      setFlow(identity.current.flow);
      setFailure(
        "Page Read is unavailable because browser storage could not open.",
      );
    }
    return () => {
      controller.abort();
      pendingDecision.current?.("deny");
    };
  }, [gateway, enabled]);
  const tools = useCallback(
    async (conversation: string | null): Promise<ReadAdvertisements> => {
      if (!enabled || !readPageAvailable()) return [];
      if (!journal.current || !identity.current)
        return [{ name: READ_TOOL_NAME, approval: "reject" }];
      if (!conversation) return [{ name: READ_TOOL_NAME, approval: "ask" }];
      try {
        const state = await journal.current.transact(
          journalKey(gateway, conversation),
          (state) => pruneReadJournal(state, Date.now()),
        );
        setAllowed(state.allow);
        setRejected(state.rejected);
        return readAdvertisements(state);
      } catch {
        return [{ name: READ_TOOL_NAME, approval: "reject" }];
      }
    },
    [gateway, enabled],
  );
  const connect = useCallback((value: ReadTransport) => {
    transport.current = value;
    return () => {
      if (transport.current === value) transport.current = null;
    };
  }, []);
  const begin = useCallback((request: string) => {
    initiated.current = new Set([...initiated.current, request]);
  }, []);
  const enqueue = useCallback(
    (raw: ReadHandoff, live: boolean, settle: boolean) => {
      const operation = ReadHandoffSchema.parse(raw);
      const queuedId = receiptKey(operation, operation.calls[0].call_id);
      if (queued.current.has(queuedId)) return;
      queued.current = new Set([...queued.current, queuedId]);
      setFailure(null);
      setOperations((current) =>
        current.some(
          (item) =>
            item.cursor === operation.cursor &&
            item.calls[0].call_id === operation.calls[0].call_id,
        )
          ? current
          : [...current, operation],
      );
      queue.current = queue.current
        .then(async () => {
          const saved = journal.current;
          const owner = identity.current;
          const channel = transport.current;
          const signal = lifetime.current?.signal;
          if (
            !saved ||
            !owner ||
            !channel ||
            signal?.aborted ||
            owner.flow !== operation.browser_flow_id
          )
            throw new Error("Read ownership unavailable");
          const engine: ReadEngine = {
            journal: saved,
            gateway,
            epoch: owner.epoch,
            live,
            signal,
            now: Date.now,
            location: channel.location,
            ready: channel.ready,
            capture: () => readCurrentPage(channel.location()),
            permission: () =>
              new Promise((resolve) => {
                pendingDecision.current = resolve;
                setPrompt(() => resolve);
              }),
            stage: channel.deliver,
          };
          await withReadOwner(gateway, owner.flow, () =>
            settle
              ? settleReadWithoutInvocation(engine, operation)
              : executeReadHandoff(engine, operation),
          );
          const state = await saved.transact(
            journalKey(gateway, operation.conversation_id),
            (state) => state,
          );
          setAllowed(state.allow);
          setRejected(state.rejected);
          setPrompt(null);
          pendingDecision.current = null;
          setOperations((current) =>
            current.filter(
              (item) =>
                item.cursor !== operation.cursor ||
                item.calls[0].call_id !== operation.calls[0].call_id,
            ),
          );
        })
        .catch(() => {
          if (!lifetime.current?.signal.aborted)
            setFailure(
              "A browser result is retained or uncertain. Retry saved delivery or explicitly finish without rereading.",
            );
        })
        .finally(() => {
          queued.current = new Set(
            [...queued.current].filter((id) => id !== queuedId),
          );
        });
    },
    [gateway],
  );
  const receive = useCallback(
    (operation: ReadHandoff) => {
      const operationKey = receiptKey(operation, operation.calls[0].call_id);
      const duplicate = seen.current.has(operationKey);
      const live = liveReadOperation(
        operation,
        initiated.current,
        seen.current,
      );
      seen.current = new Set([...seen.current, operationKey]);
      if (live) enqueue(operation, true, false);
      else if (duplicate) enqueue(operation, false, false);
      else
        setOperations((current) =>
          current.some(
            (item) =>
              item.cursor === operation.cursor &&
              item.calls[0].call_id === operation.calls[0].call_id,
          )
            ? current
            : [...current, operation],
        );
    },
    [enqueue],
  );
  const recalled = useCallback(
    async (value: unknown) => {
      try {
        const recalled = parseReadRecall(value);
        const saved = journal.current;
        const owner = identity.current;
        setInterrupted(recalled.interrupted_request_id);
        if (!saved || !owner) {
          setOperations(recalled.operations);
          return;
        }
        const state = await saved.transact(
          journalKey(gateway, recalled.conversation_id),
          (state) => pruneReadJournal(state, Date.now()),
        );
        const recovered = recoverReadOutbox(
          state,
          recalled.operations,
          owner.flow,
          Date.now(),
        );
        setOperations(recovered.operations);
        for (const operation of recovered.deliveries)
          enqueue(operation, false, false);
      } catch {
        setFailure(
          "Browser-operation recovery is unavailable; no page read was repeated.",
        );
      }
    },
    [gateway, enqueue],
  );
  const decide = useCallback((value: ReadDecision) => {
    if (value === "deny") setRejected(true);
    trackChatbotInteraction(
      value === "deny"
        ? ChatbotInteraction.DenyRead
        : value === "once"
          ? ChatbotInteraction.AllowReadOnce
          : ChatbotInteraction.AllowReadConversation,
    );
    const resolve = pendingDecision.current;
    pendingDecision.current = null;
    setPrompt(null);
    resolve?.(value);
  }, []);
  const revoke = useCallback(
    async (conversation: string) => {
      if (journal.current)
        await revokeRead(journal.current, journalKey(gateway, conversation));
      setAllowed(false);
      setRejected(false);
      trackChatbotInteraction(ChatbotInteraction.RevokeRead);
    },
    [gateway],
  );
  return (
    <Context.Provider
      value={{
        enabled,
        flow,
        tools,
        connect,
        begin,
        receive,
        recalled,
        prompt,
        decide,
        allowed,
        rejected,
        revoke,
        operations,
        retry: (operation, settle) => {
          trackChatbotInteraction(ChatbotInteraction.RetryRead);
          enqueue(operation, false, settle);
        },
        failure,
        interrupted,
        finished: () => setInterrupted(null),
        recover: () => {
          if (interrupted) void transport.current?.recover(interrupted);
        },
        reset: () => {
          pendingDecision.current?.("deny");
          pendingDecision.current = null;
          setPrompt(null);
          setOperations([]);
          setAllowed(false);
          setRejected(false);
          setFailure(null);
          setInterrupted(null);
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
