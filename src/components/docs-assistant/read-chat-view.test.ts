import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReadChatView } from "./read-chat-view";

const actions = {
  toggle: () => {},
  startNew: () => {},
  revoke: () => {},
  submit: () => {},
  decide: () => {},
  retryGeneration: () => {},
  recover: () => {},
  changeMessage: () => {},
};
test("Read view exposes explicit decisions and revocation, without executable message markup", () => {
  const html = renderToStaticMarkup(
    createElement(ReadChatView, {
      ...actions,
      opened: true,
      busy: false,
      allowed: true,
      paused: false,
      message: "",
      bubbles: [
        {
          id: "customer",
          role: "customer",
          content: "<script>credential</script>",
        },
      ],
      prompt: true,
      failure: null,
      interrupted: true,
      pending: true,
    }),
  );
  expect(html).toContain("Allow once");
  expect(html).toContain("Allow for conversation");
  expect(html).toContain("Deny");
  expect(html).toContain("Revoke page Read permission");
  expect(html).toContain("Retry interrupted response");
  expect(html).not.toContain("<script>");
  expect(html).toContain("&lt;script&gt;");
  expect(html).toContain("No query runs.");
  expect(html).toContain("api@whitepages.com");
});
test("Read view starts minimized and preserves the cookie-banner offset", () => {
  const html = renderToStaticMarkup(
    createElement(ReadChatView, {
      ...actions,
      opened: false,
      busy: false,
      allowed: false,
      paused: false,
      message: "",
      bubbles: [],
      prompt: false,
      failure: null,
      interrupted: false,
      pending: false,
    }),
  );
  expect(html).toContain("--cookie-consent-height");
  expect(html).not.toContain('role="dialog"');
  expect(html).not.toContain("Allow once");
});
