import amplitude from "./amplitude";

export enum ChatbotInteraction {
  Open = "open",
  Minimize = "minimize",
  Message = "message",
  NewConversation = "new_conversation",
  RetryRecall = "retry_recall",
  FollowLink = "follow_link",
  FollowPrefilledLink = "follow_prefilled_link",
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
