import { describe, expect, it } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createOpenAPI } from "fumadocs-openapi/server";
import { AssistantAnswer } from "../components/docs-assistant/answer";
import { parseEvent, parseRecall } from "./docs-assistant";
import {
  knownAssistantLinks,
  mergeLinks,
  parseLinks,
  prefillPreview,
  readPrefill,
} from "./docs-assistant-links";
import { planPrefill, prefillParameters } from "./docs-assistant-prefill";
import recorded from "./docs-assistant-links.fixture.json";
import {
  safeUrlEnrichment,
  safeUrlProperties,
  withoutPrefill,
} from "./docs-assistant-privacy";

const parameters = prefillParameters([
  {
    name: "phone",
    in: "path",
    schema: { type: "string", pattern: "^[+0-9]+$" },
  },
  {
    name: "limit",
    in: "query",
    schema: { type: "integer", minimum: 1, maximum: 100 },
  },
  { name: "name", in: "query", schema: { type: ["string", "null"] } },
  { name: "token", in: "query", schema: { type: "string", writeOnly: true } },
]);
function url(path: unknown, query: unknown = {}, version = 1): string {
  return `${recorded.page_url}?${new URLSearchParams({ prefill: JSON.stringify({ version, path, query }) })}`;
}

describe("inline prepared examples", () => {
  it("consumes sanitized client-visible metadata in streaming and recall", () => {
    const links = parseLinks([recorded]);
    expect(links).toHaveLength(1);
    expect(links[0].placeholder).toBe(recorded.placeholder);
    expect(
      parseEvent({ type: "assistant_text", content: "", links: [recorded] }),
    ).toEqual({ type: "assistant_text", content: "", links });
    const recall = parseRecall({
      conversation_id: "a899c12d-3e77-4faa-8cce-79bf57761ccd",
      records: [
        {
          id: "341d824e-f8b0-429f-b0c6-800048e6d433",
          role: "assistant",
          content: `Try ${recorded.placeholder}.`,
          created_at: "2026-12-04T12:00:00Z",
          links: [recorded],
        },
      ],
      interrupted: false,
    });
    expect(recall.records[0].links).toEqual(links);
    expect(mergeLinks(links, links)).toHaveLength(1);
    expect(
      knownAssistantLinks([
        { role: "assistant", links },
        { role: "assistant", links },
      ]),
    ).toEqual(links);
    expect(knownAssistantLinks([{ role: "customer", links }])).toEqual([]);
  });
  it("keeps bad metadata from discarding an otherwise valid answer", () => {
    const invalid = [
      { ...recorded, version: 2 },
      { ...recorded, url: "javascript:alert(1)" },
      {
        ...recorded,
        page_url: "//other.invalid/docs",
        url: "//other.invalid/docs?prefill=x",
      },
      { ...recorded, url: recorded.url + "&other=value" },
      { ...recorded, inputs: { path: { phone: "different" }, query: {} } },
    ];
    for (const link of invalid) {
      expect(
        parseEvent({
          type: "assistant_text",
          content: "Still useful.",
          links: [link, recorded],
        }),
      ).toMatchObject({
        content: "Still useful.",
        links: parseLinks([recorded]),
      });
    }
    expect(
      parseEvent({ type: "assistant_text", content: "Old reply." }),
    ).toEqual({ type: "assistant_text", content: "Old reply." });
    expect(parseLinks({ wrong: "shape" })).toEqual([]);
  });
  it("replaces only inline placeholders, leaving unknown markers, code and ordinary links alone", () => {
    const content = `Try ${recorded.placeholder} now.\n\n\`${recorded.placeholder}\`\n\n[ordinary](/docs/documentation/phone-search)\n\n[not a chip ${recorded.placeholder}](/docs)\n\n{{prefilled_link:unknown}}`;
    const html = renderToStaticMarkup(
      createElement(AssistantAnswer, {
        content,
        links: parseLinks([{ ...recorded, annotation: "not customer text" }]),
      }),
    );
    expect(
      html.match(/data-testid="docs-assistant-example-chip"/g),
    ).toHaveLength(1);
    expect(html).toContain("Phone lookup");
    expect(html).toContain("path.phone: &quot;12065550198&quot;");
    expect(html).toContain("No query runs automatically.");
    expect(html).toContain(`<code>${recorded.placeholder}</code>`);
    expect(html).toContain("{{prefilled_link:unknown}}");
    expect(html).toContain('href="/docs/documentation/phone-search"');
    expect(html).not.toContain("/docs/docs/");
    expect(html).not.toContain("not customer text");
    expect(
      renderToStaticMarkup(
        createElement(AssistantAnswer, {
          content: "No example here.",
          links: parseLinks([recorded]),
        }),
      ),
    ).not.toContain("example-chip");
    expect(
      renderToStaticMarkup(
        createElement(AssistantAnswer, { content: recorded.placeholder }),
      ),
    ).toContain(recorded.placeholder);
  });
  it("renders labels and preview values as text rather than HTML", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantAnswer, {
        content: recorded.placeholder,
        links: parseLinks([{ ...recorded, label: "<img src=x>" }]),
      }),
    );
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).not.toContain("<img");
  });
});

describe("prepared example analytics privacy", () => {
  it("preserves URL forms, remaining parameters and fragments when redacting", () => {
    for (const [input, expected] of [
      [
        "https://docs.example.test/docs?prefill=sample&campaign=a%26b#example",
        "https://docs.example.test/docs?campaign=a%26b#example",
      ],
      ["/docs?prefill=sample&prefill=another", "/docs"],
      [
        "//docs.example.test/docs?prefill=sample&campaign=keep#example",
        "//docs.example.test/docs?campaign=keep#example",
      ],
      [
        "https://preview:placeholder@docs.example.test/docs?prefill=sample",
        "https://docs.example.test/docs",
      ],
      ["/docs?campaign=keep%20encoding", "/docs?campaign=keep%20encoding"],
    ])
      expect(withoutPrefill(input)).toBe(expected);
  });
  it("removes prepared inputs from current, referring and SDK URL properties", async () => {
    const address = `https://api.whitepages.com${recorded.url}&docChat=1#example`;
    expect(withoutPrefill(address)).toBe(
      `https://api.whitepages.com${recorded.page_url}?docChat=1#example`,
    );
    expect(
      withoutPrefill("https://api.whitepages.com/docs?campaign=normal"),
    ).toBe("https://api.whitepages.com/docs?campaign=normal");
    const properties = safeUrlProperties({
      Url: address,
      ReferringUrl: address,
      PageType: "APIDocumentation",
      count: 1,
    });
    expect(JSON.stringify(properties)).not.toContain("12065550198");
    expect(properties.count).toBe(1);
    const plugin = safeUrlEnrichment({
      name: "fixture",
      type: "enrichment",
      setup: async () => {},
      execute: async (event) => ({
        ...event,
        event_properties: {
          "[Amplitude] Page Location": address,
          "[Amplitude] Previous Page Location": address,
        },
        user_properties: { $setOnce: { initial_referrer: address } },
      }),
    });
    const enriched = await plugin.execute({
      event_type: "ViewedAPIDocumentation",
    });
    expect(enriched?.event_type).toBe("ViewedAPIDocumentation");
    expect(JSON.stringify(enriched)).not.toContain("12065550198");
  });
});

describe("click-to-prefill data", () => {
  it("uses the pinned Fumadocs operation schema without a second parameter catalog", async () => {
    const source = createOpenAPI({
      input: () => ({
        fixture: {
          openapi: "3.2.0",
          info: { title: "Fixture", version: "1" },
          paths: {
            "/phone/{phone}": {
              get: {
                parameters: [
                  {
                    name: "phone",
                    in: "path",
                    required: true,
                    schema: { $ref: "#/components/schemas/Phone" },
                  },
                ],
                responses: { "200": { description: "OK" } },
              },
            },
          },
          components: {
            schemas: { Phone: { type: "string", pattern: "^[+0-9]+$" } },
          },
        },
      }),
    });
    const document = await source.getSchema("fixture");
    const definitions =
      document.dereferenced.paths?.["/phone/{phone}"]?.get?.parameters ?? [];
    expect(planPrefill(recorded.url, prefillParameters(definitions))).toEqual({
      status: "ready",
      fields: [{ location: "path", name: "phone", value: "12065550198" }],
    });
  });
  it("decodes once and plans changes only for documented path/query controls", () => {
    const address = url(
      { phone: "+12065550198" },
      { name: "A & +/#?%2F", limit: 2 },
    );
    const plan = planPrefill(address, parameters);
    expect(plan).toEqual({
      status: "ready",
      fields: [
        { location: "path", name: "phone", value: "+12065550198" },
        { location: "query", name: "limit", value: 2 },
        { location: "query", name: "name", value: "A & +/#?%2F" },
      ],
    });
    expect(
      prefillPreview({
        path: { phone: "+12065550198" },
        query: { name: null },
      }),
    ).toContain("query.name: (clear)");
    expect(readPrefill(`https://api.whitepages.com${recorded.url}`)).toEqual({
      status: "ready",
      inputs: recorded.inputs,
    });
  });
  it("clears omitted and nullable controls rather than merging prior example defaults", () => {
    expect(planPrefill(url({}, { name: null }), parameters)).toEqual({
      status: "ready",
      fields: [
        { location: "path", name: "phone", value: undefined },
        { location: "query", name: "limit", value: undefined },
        { location: "query", name: "name", value: undefined },
      ],
    });
    expect(planPrefill(recorded.page_url, parameters)).toEqual({
      status: "absent",
    });
  });
  it("rejects the whole plan for unsupported, credential, malformed or oversized inputs", () => {
    for (const address of [
      url({ phone: 123 }),
      url({ phone: "invalid!" }),
      url({}, { limit: "2" }),
      url({}, { limit: 0 }),
      url({}, { unknown: "value" }),
      url({}, { token: "sentinel" }),
      url({}, { "x-api-key": "sentinel" }),
      url({}, {}, 2),
      `${recorded.page_url}?prefill=broken`,
      `${recorded.url}&prefill={}`,
      url({}, { name: "x".repeat(5000) }),
      `${recorded.page_url}?prefill=${encodeURIComponent(JSON.stringify({ version: 1, path: {}, query: {}, header: { "x-api-key": "sentinel" } }))}`,
    ])
      expect(planPrefill(address, parameters)).toEqual({ status: "invalid" });
  });
});
