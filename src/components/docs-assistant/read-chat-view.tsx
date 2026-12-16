"use client";
import { AssistantAnswer } from "./answer";
import { AssistantDisclaimer } from "./disclaimer";
import { AssistantWelcome } from "./welcome";
import type { PrefilledLink } from "@/lib/docs-assistant-links";
import type { ReadDecision } from "@/lib/docs-assistant-read-engine";

export interface ReadBubble {
  readonly id: string;
  readonly role: "customer" | "assistant";
  readonly content: string;
  readonly links?: readonly PrefilledLink[];
}
interface Props {
  readonly opened: boolean;
  readonly busy: boolean;
  readonly allowed: boolean;
  readonly paused: boolean;
  readonly message: string;
  readonly bubbles: readonly ReadBubble[];
  readonly prompt: boolean;
  readonly failure: string | null;
  readonly interrupted: boolean;
  readonly pending: boolean;
  readonly toggle: () => void;
  readonly startNew: () => void;
  readonly revoke: () => void;
  readonly submit: (text: string) => void;
  readonly decide: (decision: ReadDecision) => void;
  readonly retryGeneration: () => void;
  readonly recover: (settle: boolean) => void;
  readonly changeMessage: (text: string) => void;
}
export function ReadChatView(props: Props) {
  return (
    <>
      <button
        data-testid="docs-assistant-open"
        style={{ bottom: "calc(var(--cookie-consent-height, 0px) + 1.25rem)" }}
        className="fixed bottom-5 right-5 z-50 rounded-full bg-fd-primary p-4 text-fd-primary-foreground"
        aria-label={props.opened ? "Minimize Doc" : "Ask Doc"}
        onClick={props.toggle}
      >
        Doc
      </button>
      {props.opened && (
        <section
          role="dialog"
          aria-label="Doc"
          data-testid="docs-assistant-panel"
          style={{
            bottom: "calc(var(--cookie-consent-height, 0px) + 5.5rem)",
            height:
              "min(70dvh, 38rem, calc(100dvh - var(--cookie-consent-height, 0px) - 6.5rem))",
          }}
          className="fixed bottom-20 right-3 z-50 flex max-h-[75dvh] w-[min(25rem,calc(100vw-1.5rem))] flex-col rounded-xl border bg-fd-background p-3 shadow-xl"
        >
          <header className="flex justify-between">
            <strong>Doc</strong>
            <button disabled={props.busy} onClick={props.startNew}>
              New conversation
            </button>
          </header>
          {props.allowed && (
            <button onClick={props.revoke}>Revoke page Read permission</button>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {!props.bubbles.length && !props.busy && (
              <AssistantWelcome onSelect={props.submit} />
            )}
            {props.bubbles.map((bubble) => (
              <article key={bubble.id} className="my-3">
                <strong>{bubble.role === "customer" ? "You" : "Doc"}</strong>
                {bubble.role === "customer" ? (
                  <p className="whitespace-pre-wrap">{bubble.content}</p>
                ) : (
                  <AssistantAnswer
                    content={bubble.content}
                    links={bubble.links}
                  />
                )}
              </article>
            ))}
          </div>
          {props.prompt && (
            <div role="group" aria-label="Allow Doc to read this page?">
              <p>
                Share current request inputs and the displayed response with
                Doc? No query runs. Do not put credentials in ordinary inputs.
              </p>
              {(["deny", "once", "conversation"] as const).map((decision) => (
                <button
                  key={decision}
                  className="m-1 rounded border p-2"
                  onClick={() => props.decide(decision)}
                >
                  {decision === "deny"
                    ? "Deny"
                    : decision === "once"
                      ? "Allow once"
                      : "Allow for conversation"}
                </button>
              ))}
            </div>
          )}
          {props.failure && <p role="alert">{props.failure}</p>}
          {props.interrupted && !props.busy && (
            <button onClick={props.retryGeneration}>
              Retry interrupted response
            </button>
          )}
          {props.pending && !props.busy && (
            <div>
              <button onClick={() => props.recover(false)}>
                Retry saved result delivery
              </button>
              <button onClick={() => props.recover(true)}>
                Finish interrupted read without rereading
              </button>
            </div>
          )}
          {props.busy && !props.prompt && <p role="status">Working…</p>}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              props.submit(props.message);
            }}
          >
            <textarea
              aria-label="Message Doc"
              disabled={props.busy || props.pending || props.paused}
              value={props.message}
              onChange={(event) => props.changeMessage(event.target.value)}
              maxLength={8192}
            />
            <button
              disabled={
                props.busy ||
                props.pending ||
                props.paused ||
                !props.message.trim()
              }
            >
              Send
            </button>
          </form>
          <AssistantDisclaimer />
        </section>
      )}
    </>
  );
}
