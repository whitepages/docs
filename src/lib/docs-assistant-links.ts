import { z } from "zod";
import { DOCS_BASE_PATH } from "./docs-prefix.mjs";

export const RootPathSchema = z
  .string()
  .max(2048)
  .regex(/^\/(?!\/)[^?#\\\x00-\x20]*$/);
const JsonSchema = z.json();
export type JsonValue = z.infer<typeof JsonSchema>;
const ValuesSchema = z
  .record(z.string(), JsonSchema)
  .refine((values) => Object.keys(values).length <= 64);
export const PrefillInputsSchema = z
  .strictObject({ path: ValuesSchema, query: ValuesSchema })
  .readonly();
export type PrefillInputs = z.infer<typeof PrefillInputsSchema>;
const PayloadSchema = z.strictObject({
  version: z.literal(1),
  path: ValuesSchema,
  query: ValuesSchema,
});
const credentialNames = new Set([
  "apikey",
  "xapikey",
  "authorization",
  "cookie",
  "password",
  "accesstoken",
  "clientsecret",
  "proto",
  "prototype",
  "constructor",
]);

export function credentialName(name: string): boolean {
  return credentialNames.has(name.toLowerCase().replace(/[-_]/g, ""));
}

export type PrefillRead =
  | { readonly status: "absent" }
  | { readonly status: "invalid" }
  | { readonly status: "ready"; readonly inputs: PrefillInputs };

export function readPrefill(address: string): PrefillRead {
  try {
    const url = new URL(address, "https://docs.invalid");
    if (!url.searchParams.has("prefill")) return { status: "absent" };
    if (
      new TextEncoder().encode(url.pathname + url.search + url.hash).length >
        4096 ||
      url.searchParams.getAll("prefill").length !== 1
    )
      return { status: "invalid" };
    const parsed = PayloadSchema.safeParse(
      JSON.parse(url.searchParams.get("prefill") ?? ""),
    );
    if (!parsed.success) return { status: "invalid" };
    const { path, query } = parsed.data;
    if ([...Object.keys(path), ...Object.keys(query)].some(credentialName))
      return { status: "invalid" };
    return { status: "ready", inputs: { path, query } };
  } catch {
    return { status: "invalid" };
  }
}

function sameJson(first: JsonValue, second: JsonValue): boolean {
  if (first === second) return true;
  if (Array.isArray(first) && Array.isArray(second))
    return (
      first.length === second.length &&
      first.every((value, index) => sameJson(value, second[index]))
    );
  if (
    first &&
    second &&
    typeof first === "object" &&
    typeof second === "object" &&
    !Array.isArray(first) &&
    !Array.isArray(second)
  ) {
    const entries = Object.entries(first);
    return (
      entries.length === Object.keys(second).length &&
      entries.every(
        ([key, value]) =>
          Object.hasOwn(second, key) && sameJson(value, second[key]),
      )
    );
  }
  return false;
}

const LinkSchema = z
  .object({
    type: z.literal("prefilled_navigation_link"),
    version: z.literal(1),
    placeholder: z
      .string()
      .regex(
        /^\{\{prefilled_link:[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\}\}$/,
      ),
    label: z
      .string()
      .min(1)
      .refine((label) => Array.from(label).length <= 80)
      .regex(/^[^\x00-\x1f\x7f]+$/),
    doc_id: z.string(),
    title: z.string(),
    page_url: RootPathSchema,
    url: z.string().max(4096),
    inputs: PrefillInputsSchema,
  })
  .refine((link) => {
    try {
      if (
        link.page_url !== DOCS_BASE_PATH &&
        !link.page_url.startsWith(`${DOCS_BASE_PATH}/`)
      )
        return false;
      if (
        !link.url.startsWith(`${link.page_url}?prefill=`) ||
        /[\\\x00-\x20]/.test(link.url)
      )
        return false;
      const url = new URL(link.url, "https://docs.invalid");
      const payload = readPrefill(link.url);
      return (
        url.origin === "https://docs.invalid" &&
        url.pathname === link.page_url &&
        !url.hash &&
        [...url.searchParams.keys()].length === 1 &&
        payload.status === "ready" &&
        sameJson(payload.inputs.path, link.inputs.path) &&
        sameJson(payload.inputs.query, link.inputs.query)
      );
    } catch {
      return false;
    }
  })
  .readonly();
export type PrefilledLink = z.infer<typeof LinkSchema>;

export function parseLinks(value: unknown): readonly PrefilledLink[] {
  const items = z.array(z.unknown()).safeParse(value);
  if (!items.success) return [];
  return items.data.flatMap((item) => {
    try {
      const parsed = LinkSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  });
}
export const LinksSchema = z.unknown().transform(parseLinks).optional();

export function mergeLinks(
  current: readonly PrefilledLink[],
  incoming: readonly PrefilledLink[],
): readonly PrefilledLink[] {
  return [
    ...new Map(
      [...current, ...incoming].map((link) => [link.placeholder, link]),
    ).values(),
  ];
}

export function knownAssistantLinks(
  records: readonly {
    readonly role: "customer" | "assistant";
    readonly links?: readonly PrefilledLink[];
  }[],
): readonly PrefilledLink[] {
  return mergeLinks(
    [],
    records.flatMap((record) =>
      record.role === "assistant" ? (record.links ?? []) : [],
    ),
  );
}

export function prefillPreview(inputs: PrefillInputs): string {
  return (
    (["path", "query"] as const)
      .flatMap((location) =>
        Object.entries(inputs[location]).map(
          ([name, value]) =>
            `${location}.${name}: ${value === null ? "(clear)" : JSON.stringify(value)}`,
        ),
      )
      .join("\n") || "No path or query inputs."
  );
}
