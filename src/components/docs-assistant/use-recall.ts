"use client";

import { useEffect, useState } from "react";
import {
  assistantDestination,
  parseRecall,
  RecallStatus,
  type BrowserRecall,
} from "@/lib/docs-assistant";
import type { ReadRecallOptions } from "@/lib/docs-assistant-read-client";
import {
  browserConversationStorage,
  readConversation,
  forgetConversation,
  migrateConversation,
} from "@/lib/docs-assistant-storage";

export function useConversationRecall(
  gateway: string,
  onRecall: (
    recall: ReturnType<typeof parseRecall>,
    signal: AbortSignal,
  ) => Promise<void>,
  onStorageChange: (unavailable: boolean) => void,
  browser?: ReadRecallOptions,
): { status: RecallStatus; retry: () => void; reset: () => void } {
  const [status, setStatus] = useState<RecallStatus>(RecallStatus.Loading);
  const [attempt, setAttempt] = useState(0);
  const browserFlow = browser?.flow;
  const browserTools = browser?.tools;
  const onBrowserRecall = browser?.recalled;

  useEffect(() => {
    if (browserTools && !browserFlow) return;
    const storage = browserConversationStorage();
    const controller = new AbortController();
    setStatus(RecallStatus.Loading);
    const timeout = setTimeout(() => {
      setStatus(RecallStatus.Failed);
      controller.abort();
    }, 15_000);

    async function restore(): Promise<void> {
      try {
        const migrated = await migrateConversation(storage, gateway, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        onStorageChange(!migrated);
        const conversationId = readConversation(storage, gateway);
        if (!conversationId) {
          setStatus(RecallStatus.Ready);
          return;
        }
        const request: BrowserRecall = {
          conversation_id: conversationId,
          browser_flow_id: browserFlow ?? crypto.randomUUID(),
        };
        const response = await fetch(
          assistantDestination(gateway, "conversations/recall"),
          {
            method: "POST",
            credentials: "omit",
            cache: "no-store",
            referrerPolicy: "no-referrer",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
              baggage: "app_id=public-api-docs,caller=docs-assistant",
            },
            body: JSON.stringify(
              browserTools
                ? {
                    ...request,
                    browser_tools: await browserTools(conversationId),
                  }
                : request,
            ),
          },
        );
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          const forgotten = await forgetConversation(
            storage,
            gateway,
            conversationId,
            { signal: controller.signal },
          );
          if (controller.signal.aborted) return;
          onStorageChange(!forgotten);
        } else {
          if (!response.ok) throw new Error("Recall unavailable");
          const value: unknown = await response.json();
          const recalled = parseRecall(value);
          if (controller.signal.aborted) return;
          if (recalled.conversation_id !== conversationId)
            throw new Error("Recall identity mismatch");
          await onRecall(recalled, controller.signal);
          await onBrowserRecall?.(value);
        }
        if (!controller.signal.aborted) setStatus(RecallStatus.Ready);
      } catch {
        if (!controller.signal.aborted) setStatus(RecallStatus.Failed);
      } finally {
        clearTimeout(timeout);
      }
    }
    void restore();
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [
    gateway,
    onRecall,
    onStorageChange,
    attempt,
    browserFlow,
    browserTools,
    onBrowserRecall,
  ]);

  return {
    status,
    retry: () => {
      setStatus(RecallStatus.Loading);
      setAttempt((current) => current + 1);
    },
    reset: () => setStatus(RecallStatus.Ready),
  };
}
