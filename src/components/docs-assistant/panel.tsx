"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type JSX,
} from "react";
import { ChevronDown, MessageCircle, Plus, Send } from "lucide-react";
import { AssistantAnswer } from "./answer";
import { ReadToolsProvider, useBrowserRead } from "./read-root";
import { ReadChatView } from "./read-chat-view";
import {
  parseDeliveryAcknowledgment,
  recoveryRequest,
} from "@/lib/docs-assistant-read-client";
import {
  parseReadEvent,
  type ReadSubmission,
} from "@/lib/docs-assistant-read-protocol";
import { AssistantDisclaimer } from "./disclaimer";
import { AssistantRestoration } from "./restoration";
import {
  docsAssistantConfig,
  type DocsAssistantConfig,
} from "@/lib/docs-assistant-config";
import { useConversationRecall } from "./use-recall";
import {
  browserConversationStorage,
  readConversationIndex,
  saveConversation,
} from "@/lib/docs-assistant-storage";
import {
  conversationVisible,
  latestInteractionTime,
  latestRecordTime,
  visibleRecallRecords,
} from "@/lib/docs-assistant-history";
import {
  ChatbotInteraction,
  trackChatbotInteraction,
  analyticsAssociation,
} from "@/lib/docs-assistant-analytics";
import { DOCS_BASE_PATH } from "@/lib/docs-prefix.mjs";
import {
  assistantDestination,
  assistantActivityLabel,
  AssistantActivity,
  AssistantEventType,
  RecallStatus,
  unexpectedAssistantState,
  pageContext,
  parseCatalog,
  parseRecall,
  parseEvent,
  type BrowserTurn,
  type DocumentIdentity,
} from "@/lib/docs-assistant";
import { readParsedEvents } from "@/lib/docs-assistant-stream";
import {
  knownAssistantLinks,
  mergeLinks,
  type PrefilledLink,
} from "@/lib/docs-assistant-links";

interface Bubble {
  id: string;
  role: "customer" | "assistant";
  content: string;
  links?: readonly PrefilledLink[];
}

export function DocsAssistant({
  config = docsAssistantConfig,
}: {
  readonly config?: DocsAssistantConfig;
}): JSX.Element | null {
  if (!config.enabled) return null;
  return (
    <ReadToolsProvider
      gateway={config.gateway}
      enabled={
        process.env.NEXT_PUBLIC_DOCS_ASSISTANT_COMBINED_READ_ENABLED === "true"
      }
    >
      <Panel gateway={config.gateway} />
    </ReadToolsProvider>
  );
}

function Panel({ gateway }: { gateway: string }): JSX.Element {
  const read = useBrowserRead();
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draftMessage, setDraftMessage] = useState("");
  const [conversation, setConversation] = useState<string | null>(null);
  const currentConversation = useRef<string | null>(null);
  const [flow, setFlow] = useState<string | null>(null);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [activityLabel, setActivityLabel] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [documents, setDocuments] = useState<readonly DocumentIdentity[]>([]);
  const [contextUnavailable, setContextUnavailable] = useState(false);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const remember = useCallback(
    async (
      id: string,
      interaction: number | null,
      signal: AbortSignal,
    ): Promise<boolean> => {
      if (signal.aborted) return false;
      const storage = browserConversationStorage();
      const existing = readConversationIndex(
        storage,
        gateway,
      ).conversations.find((entry) => entry.id === id);
      const lastInteractionAt = latestInteractionTime(
        existing?.lastInteractionAt ?? null,
        interaction,
      );
      const visible = conversationVisible(lastInteractionAt, Date.now());
      currentConversation.current = visible ? id : null;
      setConversation(visible ? id : null);
      const saved = await saveConversation(storage, gateway, id, interaction, {
        signal,
      });
      if (!signal.aborted) setStorageUnavailable(!saved);
      return visible;
    },
    [gateway],
  );
  const applyRecall = useCallback(
    async (
      recalled: ReturnType<typeof parseRecall>,
      signal: AbortSignal,
      interaction: number | null = null,
    ): Promise<void> => {
      const visible = await remember(
        recalled.conversation_id,
        latestInteractionTime(latestRecordTime(recalled.records), interaction),
        signal,
      );
      if (signal.aborted) return;
      setBubbles(
        (visible ? visibleRecallRecords(recalled, Date.now()) : []).map(
          ({ id, role, content, links }) => ({
            id,
            role,
            content,
            links: role === "assistant" ? links : undefined,
          }),
        ),
      );
      setFailure(
        visible && recalled.interrupted
          ? "The previous response was interrupted. Start a new conversation if it cannot continue."
          : null,
      );
    },
    [remember],
  );
  const restoration = useConversationRecall(
    gateway,
    applyRecall,
    setStorageUnavailable,
    read?.enabled
      ? { flow: read.flow, tools: read.tools, recalled: read.recalled }
      : undefined,
  );
  const canSend =
    !busy &&
    restoration.status === RecallStatus.Ready &&
    (!read?.enabled || !!read.flow);
  const active = useRef<AbortController | null>(null);
  const idleWaiters = useRef<ReadonlySet<() => void>>(new Set());
  async function waitIdle(): Promise<void> {
    while (active.current)
      await new Promise<void>((resolve) => {
        idleWaiters.current = new Set([...idleWaiters.current, resolve]);
      });
  }
  function releaseIdle(): void {
    for (const resolve of idleWaiters.current) resolve();
    idleWaiters.current = new Set();
  }
  const deliverCurrent = useEffectEvent((input: ReadSubmission) =>
    deliverReadResult(input),
  );
  const recoverCurrent = useEffectEvent((target: string) =>
    submit("", undefined, undefined, undefined, target),
  );
  const connectRead = read?.connect;
  useEffect(
    () =>
      connectRead?.({
        ready: waitIdle,
        location: () => pageContext(window.location.href, documents),
        deliver: (input) => deliverCurrent(input),
        recover: (target) => recoverCurrent(target),
      }),
    [connectRead, gateway, documents],
  );
  const transcript = useRef<HTMLDivElement | null>(null);
  const composer = useRef<HTMLTextAreaElement | null>(null);
  const launcher = useRef<HTMLButtonElement | null>(null);
  const following = useRef(true);

  useEffect(() => {
    if (opened && restoration.status === RecallStatus.Ready)
      composer.current?.focus();
  }, [opened, restoration.status]);

  useEffect(() => {
    const element = transcript.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [bubbles, activityLabel, failure, opened]);

  function openPanel(): void {
    setOpened(true);
    trackChatbotInteraction(ChatbotInteraction.Open);
  }

  function minimize(): void {
    setOpened(false);
    trackChatbotInteraction(ChatbotInteraction.Minimize);
    launcher.current?.focus();
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${DOCS_BASE_PATH}/assistant-catalog.json`, {
      signal: controller.signal,
      credentials: "omit",
    })
      .then((response) => {
        if (!response.ok) throw new Error("Document catalog unavailable");
        return response.json();
      })
      .then((value: unknown) => setDocuments(parseCatalog(value)))
      .catch(() => {
        if (!controller.signal.aborted) setContextUnavailable(true);
      });
    return () => {
      controller.abort();
      active.current?.abort();
    };
  }, []);

  async function deliverReadResult(input: ReadSubmission): Promise<unknown> {
    const ack = Promise.withResolvers<unknown>();
    void submit("", input, ack.resolve, ack.reject);
    return ack.promise;
  }
  async function submit(
    literalMessage: string,
    browserResult?: ReadSubmission,
    onAck?: (value: unknown) => void,
    onRejected?: (error: Error) => void,
    recoveryTarget?: string,
  ): Promise<void> {
    const background = !!browserResult || !!recoveryTarget;
    if (recoveryTarget) await waitIdle();
    if (browserResult) {
      await waitIdle();
      if (currentConversation.current !== browserResult.conversation_id) {
        onRejected?.(new Error("Read result belongs to another conversation"));
        return;
      }
    }
    if (
      active.current ||
      (!background && !canSend) ||
      (!background && !literalMessage.trim())
    ) {
      onRejected?.(new Error("Conversation busy"));
      return;
    }
    const submittedAt = Date.now();
    const browserFlow =
      browserResult?.browser_flow_id ??
      (read?.enabled ? read.flow : (flow ?? crypto.randomUUID()));
    if (!browserFlow) {
      onRejected?.(new Error("Browser flow unavailable"));
      return;
    }
    const recovery =
      recoveryTarget && currentConversation.current
        ? recoveryRequest(
            gateway,
            currentConversation.current,
            browserFlow,
            recoveryTarget,
            [],
          )
        : null;
    if (recoveryTarget && !recovery) {
      setFailure("Recovery conversation unavailable");
      return;
    }
    const request =
      browserResult?.request_id ?? recovery?.request_id ?? crypto.randomUUID();
    setFlow(browserFlow);
    read?.begin(request);
    const controller = new AbortController();
    active.current = controller;
    if (!background) trackChatbotInteraction(ChatbotInteraction.Message);
    following.current = true;
    if (!background) setDraftMessage("");
    setFailure(null);
    setBusy(true);
    setActivityLabel(assistantActivityLabel(AssistantActivity.Thinking));
    setBubbles((current) => [
      ...current.filter((bubble) => !background || bubble.id !== request),
      ...(!background
        ? [
            {
              id: `${request}-customer`,
              role: "customer" as const,
              content: literalMessage,
            },
          ]
        : []),
      {
        id: request,
        role: "assistant",
        content: "",
        links: knownAssistantLinks(current),
      },
    ]);
    try {
      if (conversation)
        await remember(conversation, submittedAt, controller.signal);
      if (controller.signal.aborted) return;
      const address = assistantDestination(
        gateway,
        recovery ? "recover" : browserResult ? "tool-results" : "turns",
      );
      const turn: BrowserTurn = {
        request_id: request,
        browser_flow_id: browserFlow,
        conversation_id: conversation,
        message: literalMessage,
        page: pageContext(window.location.href, documents),
        analytics: analyticsAssociation(),
      };
      const response = await fetch(address, {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          baggage: "app_id=public-api-docs,caller=docs-assistant",
        },
        body: JSON.stringify(
          recovery
            ? {
                ...recovery,
                browser_tools:
                  (await read?.tools(recovery.conversation_id)) ?? [],
              }
            : (browserResult ??
                (read?.enabled
                  ? { ...turn, browser_tools: await read.tools(conversation) }
                  : turn)),
        ),
      });
      if (!response.ok) throw new Error("Assistant unavailable");
      if (response.headers.get("Content-Type")?.includes("application/json")) {
        const value: unknown = await response.json();
        const recalled = parseRecall(value);
        if (browserResult) onAck?.(parseDeliveryAcknowledgment(value));
        read?.recalled(value);
        await applyRecall(recalled, controller.signal, submittedAt);
      } else {
        let completion: Promise<boolean> | null = null;
        try {
          await readParsedEvents(
            response,
            (event) => {
              if (controller.signal.aborted) return;
              switch (event.type) {
                case AssistantEventType.AssistantText:
                  setBubbles((current) =>
                    current.map((bubble) =>
                      bubble.id === request
                        ? {
                            ...bubble,
                            content: bubble.content + event.content,
                            links: mergeLinks(
                              bubble.links ?? [],
                              event.links ?? [],
                            ),
                          }
                        : bubble,
                    ),
                  );
                  return;
                case "browser_tool_request":
                  completion = remember(
                    event.conversation_id,
                    submittedAt,
                    controller.signal,
                  );
                  read?.receive(event);
                  return;
                case "browser_results_accepted":
                  onAck?.(event);
                  return;
                case AssistantEventType.Activity:
                  setActivityLabel(assistantActivityLabel(event.activity));
                  return;
                case AssistantEventType.Completed:
                  read?.finished();
                  completion = remember(
                    event.conversation_id,
                    submittedAt,
                    controller.signal,
                  );
                  return;
                case AssistantEventType.Failed:
                  setFailure(
                    "The assistant could not complete this response. Your previous messages may be retained; do not treat the partial answer as complete.",
                  );
                  return;
                default:
                  return unexpectedAssistantState(event);
              }
            },
            read?.enabled ? parseReadEvent : parseEvent,
            (event) => event.type === "completed" || event.type === "failed",
          );
        } finally {
          if (completion) await completion;
        }
      }
    } catch {
      onRejected?.(
        new Error(
          "Browser result delivery is unavailable; retained data is not reread",
        ),
      );
      if (!controller.signal.aborted)
        setFailure(
          "The assistant response was interrupted or unavailable. The documentation and manual examples still work.",
        );
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        setActivityLabel("");
      }
      onRejected?.(new Error("No durable result acknowledgment was observed"));
      if (active.current === controller) active.current = null;
      releaseIdle();
    }
  }

  async function newConversation(): Promise<void> {
    if (active.current || busy || restoration.status === RecallStatus.Loading)
      return;
    const controller = new AbortController();
    active.current = controller;
    trackChatbotInteraction(ChatbotInteraction.NewConversation);
    setBusy(true);
    setActivityLabel("Starting a new conversation…");
    restoration.reset();
    read?.reset();
    currentConversation.current = null;
    setConversation(null);
    setFlow(crypto.randomUUID());
    setBubbles([]);
    setFailure(null);
    setDraftMessage("");
    following.current = true;
    const saved = await saveConversation(
      browserConversationStorage(),
      gateway,
      null,
      null,
      { signal: controller.signal },
    );
    if (!controller.signal.aborted) {
      setStorageUnavailable(!saved);
      setBusy(false);
      setActivityLabel("");
      requestAnimationFrame(() => {
        if (!controller.signal.aborted) composer.current?.focus();
      });
    }
    if (active.current === controller) active.current = null;
    releaseIdle();
  }

  return (
    <>
      <button
        ref={launcher}
        type="button"
        style={{
          bottom: "calc(var(--cookie-consent-height, 0px) + 1.25rem)",
        }}
        className="fixed right-5 z-50 grid size-14 place-items-center rounded-full bg-fd-primary text-fd-primary-foreground shadow-lg transition-colors hover:bg-fd-primary/90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-fd-ring"
        data-testid="docs-assistant-open"
        aria-label={opened ? "Minimize Doc" : "Ask Doc"}
        aria-expanded={opened}
        aria-controls={opened ? "docs-assistant-panel" : undefined}
        aria-haspopup="dialog"
        onClick={opened ? minimize : openPanel}
      >
        {opened ? (
          <ChevronDown className="size-6" aria-hidden="true" />
        ) : (
          <MessageCircle className="size-6" aria-hidden="true" />
        )}
      </button>
      {opened && (
        <section
          id="docs-assistant-panel"
          data-testid="docs-assistant-panel"
          role="dialog"
          aria-labelledby="docs-assistant-title"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              minimize();
            }
          }}
          style={{
            bottom: "calc(var(--cookie-consent-height, 0px) + 5.5rem)",
            height:
              "min(70dvh, 38rem, calc(100dvh - var(--cookie-consent-height, 0px) - 6.5rem))",
          }}
          className="fixed right-3 z-50 flex w-[min(calc(100vw-1.5rem),25rem)] flex-col overflow-hidden rounded-2xl border bg-fd-card text-fd-foreground shadow-2xl"
        >
          <header className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
            <div>
              <h2 id="docs-assistant-title" className="font-semibold">
                Doc
              </h2>
              <p className="text-xs text-fd-muted-foreground">
                Whitepages documentation assistant
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                data-testid="docs-assistant-new"
                type="button"
                aria-label="Start a new conversation"
                title="New conversation"
                disabled={busy || restoration.status === RecallStatus.Loading}
                onClick={newConversation}
                className="grid size-9 place-items-center rounded-lg text-fd-muted-foreground hover:bg-fd-muted hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring disabled:opacity-50"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="docs-assistant-dismiss"
                aria-label="Minimize Doc"
                title="Minimize"
                onClick={minimize}
                className="grid size-9 place-items-center rounded-lg text-fd-muted-foreground hover:bg-fd-muted hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
              >
                <ChevronDown className="size-4" aria-hidden="true" />
              </button>
            </div>
          </header>
          {contextUnavailable && (
            <p className="px-4 pt-3 text-xs text-fd-muted-foreground">
              Page identification is unavailable. Mention the page in your
              question.
            </p>
          )}
          <div
            ref={transcript}
            data-testid="docs-assistant-transcript"
            aria-live="polite"
            onScroll={(event) => {
              const element = event.currentTarget;
              following.current =
                element.scrollHeight -
                  element.scrollTop -
                  element.clientHeight <
                48;
            }}
            className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4"
          >
            <AssistantRestoration
              status={restoration.status}
              empty={bubbles.length === 0}
              onRetry={() => {
                trackChatbotInteraction(ChatbotInteraction.RetryRecall);
                restoration.retry();
              }}
              onSelect={(question) => void submit(question)}
            />
            {bubbles.map((bubble) => (
              <article
                data-testid={`docs-assistant-${bubble.role}`}
                key={bubble.id}
                className={
                  bubble.role === "customer"
                    ? "ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-md bg-fd-accent px-3 py-2 text-fd-accent-foreground"
                    : "min-w-0"
                }
              >
                <span className="mb-1 block text-xs font-medium text-fd-muted-foreground">
                  {bubble.role === "customer" ? "You" : "Doc"}
                </span>
                {bubble.role === "customer" ? (
                  <p className="whitespace-pre-wrap break-words text-sm">
                    {bubble.content}
                  </p>
                ) : (
                  <div className="prose prose-sm max-w-none break-words dark:prose-invert [&_pre]:max-w-full [&_pre]:overflow-x-auto">
                    <AssistantAnswer
                      content={bubble.content}
                      links={bubble.links}
                    />
                  </div>
                )}
              </article>
            ))}
            {busy && (
              <p
                data-testid="docs-assistant-activity"
                role="status"
                className="text-sm text-fd-muted-foreground"
              >
                {activityLabel}
              </p>
            )}
            <ReadChatView conversation={conversation} />
            {failure && (
              <p
                role="alert"
                data-testid="docs-assistant-failure"
                className="rounded-lg border border-red-500 p-3 text-sm"
              >
                {failure}
              </p>
            )}
          </div>
          <form
            className="shrink-0 px-3 pb-3 pt-2"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(draftMessage);
            }}
          >
            <div className="flex items-end gap-2 rounded-xl border bg-fd-background p-2 focus-within:ring-2 focus-within:ring-fd-ring">
              <label className="sr-only" htmlFor="docs-assistant-question">
                Message Doc
              </label>
              <textarea
                ref={composer}
                data-testid="docs-assistant-question"
                id="docs-assistant-question"
                value={draftMessage}
                disabled={!canSend}
                maxLength={8192}
                onChange={(event) => setDraftMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                rows={2}
                className="min-w-0 flex-1 resize-none bg-transparent px-1 py-1 text-sm outline-none placeholder:text-fd-muted-foreground"
                placeholder="What can I help you with?"
              />
              <button
                data-testid="docs-assistant-send"
                type="submit"
                aria-label="Send message"
                disabled={!canSend || !draftMessage.trim()}
                className="grid size-9 shrink-0 place-items-center rounded-lg bg-fd-primary text-fd-primary-foreground hover:bg-fd-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring disabled:opacity-50"
              >
                <Send className="size-4" aria-hidden="true" />
              </button>
            </div>
            <AssistantDisclaimer />
            {storageUnavailable && (
              <p
                role="status"
                data-testid="docs-assistant-storage-unavailable"
                className="pt-1 text-center text-xs text-fd-muted-foreground"
              >
                This browser can’t remember chat changes after you leave this
                page.
              </p>
            )}
          </form>
        </section>
      )}
    </>
  );
}
