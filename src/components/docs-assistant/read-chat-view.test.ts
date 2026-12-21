import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReadDecisionPrompt, ReadChatView } from "./read-chat-view";
import { ReadToolsProvider } from "./read-root";

test("Read approval explicitly permits the model to finish and does not offer query execution", () => {
  const html = renderToStaticMarkup(
    createElement(ReadDecisionPrompt, { decide: () => {} }),
  );
  for (const text of [
    "Deny",
    "Allow once",
    "Allow for conversation",
    "No query runs.",
    "Doc can finish its answer while you decide.",
  ])
    expect(html).toContain(text);
  expect(html).not.toContain("Run query");
  expect(html).not.toContain("<form");
});
test("the Read provider adds no second chat, protocol selector, or storage access during rendering", () => {
  for (const enabled of [false, true]) {
    const html = renderToStaticMarkup(
      createElement(
        ReadToolsProvider,
        {
          gateway: "https://chat.example.test",
          enabled,
        },
        createElement(ReadChatView, { conversation: null }),
      ),
    );
    expect(html).toBe("");
  }
});
