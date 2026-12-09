import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantDisclaimer } from "./disclaimer";
import { DocsAssistant } from "./panel";

test("Doc footer states its limitations and human support contact exactly", () => {
  const html = renderToStaticMarkup(createElement(AssistantDisclaimer));
  expect(html).toContain(
    "Doc is an AI assistant, and can be mistaken. Doc is unable to provide prices or make commitments. Human support is always available via email at api@whitepages.com.",
  );
});

test("enabled Doc is available without a URL-query opt-in", () => {
  const html = renderToStaticMarkup(
    createElement(DocsAssistant, {
      config: { enabled: true, gateway: "http://127.0.0.1:3101" },
    }),
  );
  expect(html).toContain('data-testid="docs-assistant-open"');
  expect(html).not.toContain('data-testid="docs-assistant-panel"');
});

test("deployment disable switch still removes Doc", () => {
  const html = renderToStaticMarkup(
    createElement(DocsAssistant, { config: { enabled: false } }),
  );
  expect(html).toBe("");
});
