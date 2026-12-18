import amplitude from "./amplitude";
import type { BrowserTurn } from "./docs-assistant";

export enum ChatbotInteraction {
  Open = "open",
  Minimize = "minimize",
  Message = "message",
  NewConversation = "new_conversation",
  RetryRecall = "retry_recall",
  FollowLink = "follow_link",
  FollowPrefilledLink = "follow_prefilled_link",
  RetryRead = "retry_read",
  DenyRead = "deny_read",
  AllowReadOnce = "allow_read_once",
  AllowReadConversation = "allow_read_conversation",
  RevokeRead = "revoke_read",
}

export function analyticsAssociation(): BrowserTurn["analytics"] {
  try {
    const session = amplitude.getSessionId();
    return {
      amplitude_user_id: amplitude.getUserId() ?? null,
      amplitude_session_id: session === undefined ? null : String(session),
    };
  } catch {
    return { amplitude_user_id: null, amplitude_session_id: null };
  }
}

type InteractionTracker = (
  eventName: "WPDocsChatbotInteraction",
  properties: { readonly EventType: ChatbotInteraction },
) => unknown;

type LinkInteraction =
  | ChatbotInteraction.FollowLink
  | ChatbotInteraction.FollowPrefilledLink;

export function trackChatbotInteraction(
  eventType: ChatbotInteraction,
  track: InteractionTracker = amplitude.track,
): void {
  try {
    track("WPDocsChatbotInteraction", { EventType: eventType });
  } catch {
    // Analytics must not block chat or link navigation.
  }
}

export function trackChatbotLink(
  eventType: LinkInteraction,
  button: number,
  track: InteractionTracker = amplitude.track,
): void {
  if (button === 0 || button === 1) trackChatbotInteraction(eventType, track);
}
