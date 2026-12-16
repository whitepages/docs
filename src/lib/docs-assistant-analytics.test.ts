import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import amplitude from "./amplitude";
import {
  ChatbotInteraction,
  trackChatbotInteraction,
  trackChatbotLink,
} from "./docs-assistant-analytics";
import { AssistantAnswer } from "@/components/docs-assistant/answer";
import { DocsAssistant } from "@/components/docs-assistant/panel";
import recorded from "./docs-assistant-links.fixture.json";
import { parseLinks } from "./docs-assistant-links";

afterEach(() => mock.restore());

test.each([
  [ChatbotInteraction.Open, "open"],
  [ChatbotInteraction.Minimize, "minimize"],
  [ChatbotInteraction.Message, "message"],
  [ChatbotInteraction.NewConversation, "new_conversation"],
  [ChatbotInteraction.RetryRecall, "retry_recall"],
  [ChatbotInteraction.FollowLink, "follow_link"],
  [ChatbotInteraction.FollowPrefilledLink, "follow_prefilled_link"],
  [ChatbotInteraction.RetryRead, "retry_read"],
  [ChatbotInteraction.DenyRead, "deny_read"],
  [ChatbotInteraction.AllowReadOnce, "allow_read_once"],
  [ChatbotInteraction.AllowReadConversation, "allow_read_conversation"],
  [ChatbotInteraction.RevokeRead, "revoke_read"],
] as const)(
  "tracks %s with only the short interaction type",
  (interaction, expected) => {
    const track = mock();
    trackChatbotInteraction(interaction, track);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("WPDocsChatbotInteraction", {
      EventType: expected,
    });
    expect(track.mock.calls[0]).toHaveLength(2);
  },
);

test("analytics failure does not throw into the user action", () => {
  const track = mock(() => {
    throw new Error("Analytics unavailable");
  });
  expect(() =>
    trackChatbotInteraction(ChatbotInteraction.Message, track),
  ).not.toThrow();
  expect(track).toHaveBeenCalledTimes(1);
});

for (const interaction of [
  ChatbotInteraction.FollowLink,
  ChatbotInteraction.FollowPrefilledLink,
] as const) {
  test.each([0, 1])(`tracks ${interaction} for mouse button %s`, (button) => {
    const track = mock();
    trackChatbotLink(interaction, button, track);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("WPDocsChatbotInteraction", {
      EventType: interaction,
    });
  });
  test.each([2, 3, 4])(
    "does not count other mouse buttons as following a link: %s",
    (button) => {
      const track = mock();
      trackChatbotLink(interaction, button, track);
      expect(track).not.toHaveBeenCalled();
    },
  );
}

test("rendering the launcher and answers does not emit user interaction events", () => {
  const track = spyOn(amplitude, "track").mockImplementation(() => ({
    promise: Promise.resolve({
      code: 200,
      message: "captured",
      event: { event_type: "test" },
    }),
  }));
  const launcher = renderToStaticMarkup(
    createElement(DocsAssistant, {
      config: { enabled: true, gateway: "http://127.0.0.1:3101" },
    }),
  );
  const answer = renderToStaticMarkup(
    createElement(AssistantAnswer, {
      content: `See [the guide](/docs/documentation/getting-started) and ${recorded.placeholder}.`,
      links: parseLinks([recorded]),
    }),
  );
  expect(launcher).toContain('data-testid="docs-assistant-open"');
  expect(answer).toContain('data-testid="docs-assistant-example-chip"');
  expect(track).not.toHaveBeenCalled();
});
