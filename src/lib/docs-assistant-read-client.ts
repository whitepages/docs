import { z } from "zod";
import { parseRecall } from "./docs-assistant";
import {
  conversationVisible,
  latestInteractionTime,
} from "./docs-assistant-history";
import {
  ConversationIndexSchema,
  readConversation,
  type ConversationIndex,
} from "./docs-assistant-storage";
import { ReadHandoffSchema } from "./docs-assistant-read-protocol";

export const ReadFirstRequestSchema = z.strictObject({
  request_id: z.uuid(),
  browser_flow_id: z.uuid(),
});
export const ReadRecoveryRequestSchema = ReadFirstRequestSchema.extend({
  conversation_id: z.uuid(),
  target_request_id: z.uuid(),
});

export function readIndexKey(gateway: string): string {
  return `docs-assistant:conversation:protocol-v2:${new URL(gateway).origin}`;
}
export function readSelection(gateway: string): {
  readonly protocol: 1 | 2;
  readonly index: ConversationIndex | null;
} {
  const raw = localStorage.getItem(readIndexKey(gateway));
  if (raw !== null) {
    const index = ConversationIndexSchema.parse(JSON.parse(raw));
    const active = index.conversations.find(
      (item) => item.id === index.activeConversation,
    );
    return {
      protocol: 2,
      index: {
        ...index,
        activeConversation:
          active && conversationVisible(active.lastInteractionAt, Date.now())
            ? active.id
            : null,
      },
    };
  }
  if (readConversation(localStorage, gateway))
    return { protocol: 1, index: null };
  return { protocol: 2, index: null };
}
export async function saveReadSelection(
  gateway: string,
  id: string | null,
  at: number | null,
): Promise<void> {
  await navigator.locks.request(
    readIndexKey(gateway),
    { mode: "exclusive", signal: AbortSignal.timeout(2_000) },
    () => {
      const raw = localStorage.getItem(readIndexKey(gateway));
      const index =
        raw === null
          ? { version: 2, activeConversation: null, conversations: [] }
          : ConversationIndexSchema.parse(JSON.parse(raw));
      const old = index.conversations.find((item) => item.id === id);
      const updated = ConversationIndexSchema.parse({
        ...index,
        activeConversation: id,
        conversations: id
          ? [
              ...index.conversations.filter((item) => item.id !== id),
              {
                id,
                lastInteractionAt: latestInteractionTime(
                  old?.lastInteractionAt ?? null,
                  at,
                ),
              },
            ]
          : index.conversations,
      });
      localStorage.setItem(readIndexKey(gateway), JSON.stringify(updated));
    },
  );
}

export function browserReadOwner(gateway: string): {
  readonly flow: string;
  readonly epoch: string;
} {
  const key = `docs-assistant:read-flow:${new URL(gateway).origin}`;
  const navigation = performance.getEntriesByType("navigation")[0];
  const parsed = z.object({ type: z.string() }).safeParse(navigation);
  const recover =
    parsed.success && ["reload", "back_forward"].includes(parsed.data.type);
  const previous = recover
    ? z.uuid().safeParse(sessionStorage.getItem(key))
    : null;
  const flow = previous?.success ? previous.data : crypto.randomUUID();
  sessionStorage.setItem(key, flow);
  return { flow, epoch: crypto.randomUUID() };
}
export async function withReadOwner<T>(
  gateway: string,
  flow: string,
  work: () => Promise<T>,
): Promise<T> {
  return navigator.locks.request(
    JSON.stringify([new URL(gateway).origin, 2, flow]),
    { mode: "exclusive", ifAvailable: true },
    (lock) => {
      if (!lock) throw new Error("Read belongs to another active page");
      return work();
    },
  );
}
export const ReadRecallExtraSchema = z.object({
  expires_at: z.string(),
  pending: ReadHandoffSchema.nullable(),
  ready_cursor: z.uuid().nullable(),
  pending_elsewhere: z.boolean(),
  interrupted_request_id: z.uuid().nullable(),
});
export function parseReadRecall(value: unknown) {
  return { ...parseRecall(value), ...ReadRecallExtraSchema.parse(value) };
}
export function readDestination(
  gateway: string,
  operation: "turns" | "conversations/recall" | "tool-results" | "recover",
): URL {
  const url = new URL(`/api/v2/docs-assistant/${operation}`, gateway);
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(url.hostname)
    )
  )
    throw new Error("Invalid Read destination");
  return url;
}
export function postRead(
  gateway: string,
  operation: "turns" | "conversations/recall" | "tool-results" | "recover",
  payload: unknown,
  signal: AbortSignal,
): Promise<Response> {
  return fetch(readDestination(gateway, operation), {
    method: "POST",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal,
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
      baggage: "app_id=public-api-docs,caller=docs-assistant",
    },
    body: JSON.stringify(payload),
  });
}
