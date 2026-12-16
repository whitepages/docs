import { z } from "zod";
import { parseRecall } from "./docs-assistant";
import {
  ReadAcknowledgmentSchema,
  ReadAdvertisementsSchema,
  ReadHandoffSchema,
  type ReadAdvertisements,
} from "./docs-assistant-read-protocol";

export const ReadRecoverySchema = z.strictObject({
  request_id: z.uuid(),
  conversation_id: z.uuid(),
  browser_flow_id: z.uuid(),
  target_request_id: z.uuid(),
  browser_tools: ReadAdvertisementsSchema,
});
export function recoveryRequest(
  gateway: string,
  conversation: string,
  flow: string,
  target: string,
  tools: ReadAdvertisements,
) {
  const key = JSON.stringify([
    new URL(gateway).origin,
    "browser-recovery",
    conversation,
    target,
  ]);
  const stored = z.uuid().safeParse(sessionStorage.getItem(key));
  const request = stored.success ? stored.data : crypto.randomUUID();
  sessionStorage.setItem(key, request);
  return ReadRecoverySchema.parse({
    request_id: request,
    conversation_id: conversation,
    browser_flow_id: flow,
    target_request_id: target,
    browser_tools: tools,
  });
}

export function browserReadOwner(gateway: string): {
  readonly flow: string;
  readonly epoch: string;
} {
  const key = `docs-assistant:read-flow:${new URL(gateway).origin}`;
  const navigation = z
    .object({ type: z.string() })
    .safeParse(performance.getEntriesByType("navigation")[0]);
  const recover =
    navigation.success &&
    ["reload", "back_forward"].includes(navigation.data.type);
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
    JSON.stringify([new URL(gateway).origin, "browser-read", flow]),
    { mode: "exclusive", ifAvailable: true },
    (lock) => {
      if (!lock) throw new Error("Read belongs to another live page");
      return work();
    },
  );
}
export function parseDeliveryAcknowledgment(value: unknown) {
  return z.object({ acknowledgment: ReadAcknowledgmentSchema }).parse(value)
    .acknowledgment;
}
export const ReadRecallExtraSchema = z.object({
  expires_at: z.string(),
  operations: z.array(ReadHandoffSchema).readonly(),
  interrupted_request_id: z.uuid().nullable(),
});
export function parseReadRecall(value: unknown) {
  return { ...parseRecall(value), ...ReadRecallExtraSchema.parse(value) };
}
export type ReadRecallOptions = {
  readonly flow: string | null;
  readonly tools: (conversation: string | null) => Promise<ReadAdvertisements>;
  readonly recalled: (value: unknown) => void | Promise<void>;
};
