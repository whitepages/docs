import type { Types } from "@amplitude/analytics-browser";

export function withoutPrefill(address: string): string {
  const absolute = /^https?:\/\//i.test(address);
  if (!absolute && !address.startsWith("/")) return address;
  try {
    const url = new URL(address, "https://docs.invalid");
    if (!url.searchParams.has("prefill")) return address;
    url.searchParams.delete("prefill");
    url.username = "";
    url.password = "";
    if (absolute) return url.href;
    return url.href.slice(
      address.startsWith("//") ? url.protocol.length : url.origin.length,
    );
  } catch {
    return address;
  }
}

function safeUrlValue(value: unknown): unknown {
  if (typeof value === "string") return withoutPrefill(value);
  if (Array.isArray(value)) return value.map(safeUrlValue);
  if (
    value &&
    typeof value === "object" &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    return safeUrlProperties(Object.fromEntries(Object.entries(value)));
  }
  return value;
}

export function safeUrlProperties(
  properties: object = {},
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(properties).map(([key, value]) => [
      key,
      safeUrlValue(value),
    ]),
  );
}

export function safeUrlEnrichment(
  plugin: Types.EnrichmentPlugin,
): Types.EnrichmentPlugin & Required<Pick<Types.EnrichmentPlugin, "execute">> {
  return {
    ...plugin,
    execute: async (event) => {
      const enriched = plugin.execute ? await plugin.execute(event) : event;
      return enriched
        ? {
            ...enriched,
            event_properties: safeUrlProperties(enriched.event_properties),
            ...(enriched.user_properties && {
              user_properties: safeUrlProperties(enriched.user_properties),
            }),
          }
        : null;
    },
  };
}
