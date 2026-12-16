"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ReadChatView } from "./read-chat-view";
import {
  ChatbotInteraction,
  trackChatbotInteraction,
  analyticsAssociation,
} from "@/lib/docs-assistant-analytics";
import {
  type BrowserTurn,
  pageContext,
  parseCatalog,
  type DocumentIdentity,
} from "@/lib/docs-assistant";
import { visibleRecallRecords } from "@/lib/docs-assistant-history";
import { mergeLinks, type PrefilledLink } from "@/lib/docs-assistant-links";
import { DOCS_BASE_PATH } from "@/lib/docs-prefix.mjs";
import { readParsedEvents } from "@/lib/docs-assistant-stream";
import {
  ReadHandoffSchema,
  parseReadEvent,
  type ReadHandoff,
  type ReadSubmission,
} from "@/lib/docs-assistant-read-protocol";
import {
  browserReadJournal,
  journalKey,
  type ReadJournal,
} from "@/lib/docs-assistant-read-journal";
import {
  executeReadHandoff,
  finishReadBatch,
  revokeRead,
  type ReadDecision,
} from "@/lib/docs-assistant-read-engine";
import { readCurrentPage } from "@/lib/docs-assistant-read-page";
import type { ReadEngine } from "@/lib/docs-assistant-read-engine";
import {
  settleReadWithoutInvocation,
  deliverReadSettlement,
} from "@/lib/docs-assistant-read-recovery";
import { prepareReadContinuation } from "@/lib/docs-assistant-read-engine";
import {
  browserReadOwner,
  ReadFirstRequestSchema,
  ReadRecoveryRequestSchema,
  parseReadRecall,
  postRead,
  readSelection,
  saveReadSelection,
  withReadOwner,
} from "@/lib/docs-assistant-read-client";

type Bubble = {
  readonly id: string;
  readonly role: "customer" | "assistant";
  readonly content: string;
  readonly links?: readonly PrefilledLink[];
};
export function ReadChat({ gateway }: { readonly gateway: string }) {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [bubbles, setBubbles] = useState<readonly Bubble[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<
    ((decision: ReadDecision) => void) | null
  >(null);
  const [pending, setPending] = useState<ReadHandoff | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [interrupted, setInterrupted] = useState<string | null>(null);
  const conversation = useRef<string | null>(null);
  const owner = useRef<{ flow: string; epoch: string } | null>(null);
  const journal = useRef<ReadJournal | null>(null);
  const active = useRef<AbortController | null>(null);
  const documents = useRef<readonly DocumentIdentity[]>([]);
  const initiated = useRef<ReadonlySet<string>>(new Set());
  const decision = useRef<((value: ReadDecision) => void) | null>(null);

  const location = () => pageContext(window.location.href, documents.current);
  async function send(
    operation: "turns" | "conversations/recall" | "tool-results" | "recover",
    payload: unknown,
    signal: AbortSignal,
  ) {
    const response = await postRead(gateway, operation, payload, signal);
    if (!response.ok) throw new Error("Assistant unavailable");
    return response;
  }
  async function apply(value: unknown) {
    const recalled = parseReadRecall(value);
    conversation.current = recalled.conversation_id;
    sessionStorage.removeItem(
      `docs-assistant:pending-start:${new URL(gateway).origin}`,
    );
    setInterrupted(recalled.interrupted_request_id);
    setBubbles(
      visibleRecallRecords(recalled, Date.now()).map((record) => ({
        ...record,
      })),
    );
    await saveReadSelection(gateway, recalled.conversation_id, null);
    if (journal.current) {
      const saved = await journal.current.transact(
        journalKey(gateway, recalled.conversation_id),
        (state) => state,
      );
      setAllowed(
        saved.allow &&
          (saved.expires_at === null ||
            Date.parse(saved.expires_at) > Date.now()),
      );
    }
    setPaused(
      recalled.pending_elsewhere ||
        (recalled.interrupted && !recalled.pending && !recalled.ready_cursor),
    );
    if (recalled.interrupted && !recalled.pending && !recalled.ready_cursor)
      setFailure(
        "The previous generation was interrupted or is still active. Start a new conversation if it cannot continue; no Read will be replayed.",
      );
    if (recalled.pending) setPending(recalled.pending);
    if (recalled.pending_elsewhere)
      setFailure(
        "A pending read belongs to another page. You may start a new conversation.",
      );
    if (recalled.ready_cursor && journal.current && owner.current) {
      const state = await journal.current.transact(
        journalKey(gateway, recalled.conversation_id),
        (state) => state,
      );
      setAllowed(state.allow);
      if (active.current) {
        const engine = engineFor(
          { browser_flow_id: owner.current.flow },
          active.current.signal,
        );
        const batch = {
          conversation_id: recalled.conversation_id,
          cursor: recalled.ready_cursor,
          browser_flow_id: owner.current.flow,
        };
        const continuation =
          state.continuation?.phase === "settle_unknown"
            ? await deliverReadSettlement(
                engine,
                state.continuation,
                recalled.expires_at,
              )
            : state.continuation?.phase === "continue"
              ? state.continuation
              : await prepareReadContinuation(engine, batch);
        await continueBatch(continuation, active.current.signal);
      }
    }
  }
  async function consume(
    response: Response,
    assistant: string,
    signal: AbortSignal,
  ) {
    if (response.headers.get("Content-Type")?.includes("application/json")) {
      await apply(await response.json());
      return;
    }
    const handoffs: ReadHandoff[] = [];
    await readParsedEvents(
      response,
      (event) => {
        if (signal.aborted) return;
        switch (event.type) {
          case "assistant_text":
            setBubbles((rows) =>
              rows.map((row) =>
                row.id === assistant
                  ? {
                      ...row,
                      content: row.content + event.content,
                      links: mergeLinks(row.links ?? [], event.links ?? []),
                    }
                  : row,
              ),
            );
            break;
          case "completed":
            conversation.current = event.conversation_id;
            sessionStorage.removeItem(
              `docs-assistant:pending-start:${new URL(gateway).origin}`,
            );
            break;
          case "failed":
            setFailure(
              "The response was interrupted. Saved read results will not be read again.",
            );
            break;
          case "awaiting_browser":
            handoffs.push(event);
            break;
          case "activity":
            break;
        }
      },
      parseReadEvent,
      (event) =>
        ["completed", "failed", "awaiting_browser"].includes(event.type),
    );
    if (conversation.current)
      await saveReadSelection(gateway, conversation.current, Date.now());
    if (handoffs[0]) {
      conversation.current = handoffs[0].conversation_id;
      sessionStorage.removeItem(
        `docs-assistant:pending-start:${new URL(gateway).origin}`,
      );
      await saveReadSelection(gateway, conversation.current, Date.now());
      await handle(handoffs[0], signal);
    }
  }
  async function continueBatch(
    submission: ReadSubmission,
    signal: AbortSignal,
  ) {
    const assistant = submission.request_id;
    setBubbles((rows) => [
      ...rows,
      { id: assistant, role: "assistant", content: "" },
    ]);
    await consume(
      await send("tool-results", submission, signal),
      assistant,
      signal,
    );
    if (journal.current && submission.phase === "continue")
      await finishReadBatch(
        journal.current,
        journalKey(gateway, submission.conversation_id),
        submission.cursor,
      );
  }
  function engineFor(
    handoff: Pick<ReadHandoff, "browser_flow_id"> &
      Partial<Pick<ReadHandoff, "request_id" | "generation_request_id">>,
    signal: AbortSignal,
  ): ReadEngine {
    const saved = journal.current;
    const identity = owner.current;
    if (!saved || !identity || identity.flow !== handoff.browser_flow_id)
      throw new Error("Read owner unavailable");
    return {
      journal: saved,
      signal,
      gateway,
      epoch: identity.epoch,
      live:
        (!!handoff.request_id && initiated.current.has(handoff.request_id)) ||
        (!!handoff.generation_request_id &&
          initiated.current.has(handoff.generation_request_id)),
      now: Date.now,
      uuid: () => {
        const id = crypto.randomUUID();
        initiated.current = new Set([...initiated.current, id]);
        return id;
      },
      location,
      permission: () =>
        new Promise((resolve) => {
          decision.current = resolve;
          setPrompt(() => resolve);
        }),
      capture: () => readCurrentPage(location()),
      stage: async (request) =>
        (await send("tool-results", request, signal)).json(),
    };
  }
  async function handle(value: ReadHandoff, signal: AbortSignal) {
    const handoff = ReadHandoffSchema.parse(value);
    setPending(handoff);
    const saved = journal.current;
    const identity = owner.current;
    if (!saved || !identity || identity.flow !== handoff.browser_flow_id)
      throw new Error("Read owner unavailable");
    const next = await withReadOwner(gateway, identity.flow, () =>
      executeReadHandoff(engineFor(handoff, signal), handoff),
    );
    setPrompt(null);
    setPending(null);
    const state = await saved.transact(
      journalKey(gateway, handoff.conversation_id),
      (state) => state,
    );
    setAllowed(state.allow);
    await continueBatch(next, signal);
  }
  const restore = useEffectEvent(async (controller: AbortController) => {
    try {
      owner.current = browserReadOwner(gateway);
      journal.current = browserReadJournal();
      const catalog = await fetch(`${DOCS_BASE_PATH}/assistant-catalog.json`, {
        signal: controller.signal,
        credentials: "omit",
      });
      if (catalog.ok) documents.current = parseCatalog(await catalog.json());
      const selected = readSelection(gateway);
      const id = selected.index?.activeConversation;
      if (!id) {
        const saved = sessionStorage.getItem(
          `docs-assistant:pending-start:${new URL(gateway).origin}`,
        );
        if (saved) {
          const first = ReadFirstRequestSchema.parse(JSON.parse(saved));
          if (first.browser_flow_id === owner.current.flow)
            await apply(
              await (
                await send("conversations/recall", first, controller.signal)
              ).json(),
            );
        }
      }
      if (id)
        await apply(
          await (
            await send(
              "conversations/recall",
              { conversation_id: id, browser_flow_id: owner.current.flow },
              controller.signal,
            )
          ).json(),
        );
    } catch {
      if (!controller.signal.aborted)
        setFailure(
          "Chat recovery is unavailable. Retry or start a new conversation; no read was repeated.",
        );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (active.current === controller) active.current = null;
    }
  });
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    void restore(controller);
    return () => {
      controller.abort();
      active.current?.abort();
      decision.current?.("deny");
    };
  }, [gateway]);
  async function submit(text: string) {
    if (
      busy ||
      paused ||
      pending ||
      active.current ||
      !text.trim() ||
      !owner.current
    )
      return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setFailure(null);
    setMessage("");
    trackChatbotInteraction(ChatbotInteraction.Message);
    const request = crypto.randomUUID();
    initiated.current = new Set([...initiated.current, request]);
    setBubbles((rows) => [
      ...rows,
      { id: request + "-customer", role: "customer", content: text },
      { id: request, role: "assistant", content: "" },
    ]);
    const turn: BrowserTurn = {
      request_id: request,
      conversation_id: conversation.current,
      browser_flow_id: owner.current.flow,
      message: text,
      page: location(),
      analytics: analyticsAssociation(),
    };
    try {
      if (!turn.conversation_id)
        sessionStorage.setItem(
          `docs-assistant:pending-start:${new URL(gateway).origin}`,
          JSON.stringify({
            request_id: turn.request_id,
            browser_flow_id: turn.browser_flow_id,
          }),
        );
      await consume(
        await send("turns", turn, controller.signal),
        request,
        controller.signal,
      );
    } catch {
      setFailure(
        "The assistant could not continue. Retained results are safe to retry without rereading.",
      );
    } finally {
      setBusy(false);
      active.current = null;
      setPrompt(null);
    }
  }
  async function recoverGeneration() {
    const identity = owner.current;
    const id = conversation.current;
    if (!identity || !id || !interrupted || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setFailure(null);
    const key = `docs-assistant:generation-recovery:${new URL(gateway).origin}:${id}`;
    try {
      const raw = sessionStorage.getItem(key);
      const saved = raw
        ? ReadRecoveryRequestSchema.parse(JSON.parse(raw))
        : null;
      const retry =
        saved?.target_request_id === interrupted &&
        saved.browser_flow_id === identity.flow;
      const request = retry
        ? saved
        : ReadRecoveryRequestSchema.parse({
            request_id: crypto.randomUUID(),
            conversation_id: id,
            browser_flow_id: identity.flow,
            target_request_id: interrupted,
          });
      sessionStorage.setItem(key, JSON.stringify(request));
      if (!retry)
        initiated.current = new Set([...initiated.current, interrupted]);
      const assistant = request.request_id;
      setBubbles((rows) => [
        ...rows,
        { id: assistant, role: "assistant", content: "" },
      ]);
      await consume(
        await send("recover", request, controller.signal),
        assistant,
        controller.signal,
      );
      sessionStorage.removeItem(key);
      setInterrupted(null);
      setPaused(false);
    } catch {
      setFailure(
        "Generation recovery could not complete. Retrying delivery will reuse its request ID; no Read is replayed.",
      );
    } finally {
      active.current = null;
      setBusy(false);
    }
  }
  async function recover(settle: boolean) {
    if (!pending || !owner.current || active.current) return;
    trackChatbotInteraction(ChatbotInteraction.RetryRead);
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setFailure(null);
    try {
      if (pending.browser_flow_id !== owner.current.flow)
        throw new Error("Wrong owner");
      if (settle) {
        const next = await withReadOwner(gateway, owner.current.flow, () =>
          settleReadWithoutInvocation(
            engineFor(pending, controller.signal),
            pending,
          ),
        );
        await continueBatch(next, controller.signal);
        setPending(null);
      } else await handle(pending, controller.signal);
    } catch {
      setFailure(
        "This page cannot recover that read. No query or read was repeated; start a new conversation if ownership was lost.",
      );
    } finally {
      active.current = null;
      setBusy(false);
    }
  }
  async function startNew() {
    if (busy) return;
    trackChatbotInteraction(ChatbotInteraction.NewConversation);
    await saveReadSelection(gateway, null, null);
    conversation.current = null;
    setBubbles([]);
    setPending(null);
    setFailure(null);
    setAllowed(false);
    setPaused(false);
    setInterrupted(null);
    sessionStorage.removeItem(
      `docs-assistant:pending-start:${new URL(gateway).origin}`,
    );
  }
  async function revoke() {
    trackChatbotInteraction(ChatbotInteraction.RevokeRead);
    if (journal.current && conversation.current)
      await revokeRead(
        journal.current,
        journalKey(gateway, conversation.current),
      );
    setAllowed(false);
  }
  return (
    <ReadChatView
      opened={opened}
      busy={busy}
      allowed={allowed}
      paused={paused}
      message={message}
      bubbles={bubbles}
      prompt={!!prompt}
      failure={failure}
      interrupted={!!interrupted}
      pending={!!pending}
      toggle={() => {
        trackChatbotInteraction(
          opened ? ChatbotInteraction.Minimize : ChatbotInteraction.Open,
        );
        setOpened(!opened);
      }}
      startNew={() => void startNew()}
      revoke={() => void revoke()}
      submit={(text) => void submit(text)}
      changeMessage={setMessage}
      retryGeneration={() => void recoverGeneration()}
      recover={(settle) => void recover(settle)}
      decide={(choice) => {
        trackChatbotInteraction(
          choice === "deny"
            ? ChatbotInteraction.DenyRead
            : choice === "once"
              ? ChatbotInteraction.AllowReadOnce
              : ChatbotInteraction.AllowReadConversation,
        );
        setPrompt(null);
        prompt?.(choice);
      }}
    />
  );
}
