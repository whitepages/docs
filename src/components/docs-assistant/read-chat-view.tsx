"use client";
import { useBrowserRead } from "./read-root";
import type { ReadDecision } from "@/lib/docs-assistant-read-engine";
export function ReadDecisionPrompt({
  decide,
}: {
  readonly decide: (decision: ReadDecision) => void;
}) {
  return (
    <div role="group" aria-label="Allow Doc to read this page?">
      <p>
        Share current request inputs and the displayed response with Doc? No
        query runs. Doc can finish its answer while you decide.
      </p>
      {(["deny", "once", "conversation"] as const).map((decision) => (
        <button
          key={decision}
          className="m-1 rounded border p-2"
          onClick={() => decide(decision)}
        >
          {decision === "deny"
            ? "Deny"
            : decision === "once"
              ? "Allow once"
              : "Allow for conversation"}
        </button>
      ))}
    </div>
  );
}
export function ReadChatView({
  conversation,
}: {
  readonly conversation: string | null;
}) {
  const read = useBrowserRead();
  if (!read?.enabled) return null;
  return (
    <>
      {(read.allowed || read.rejected) && conversation && (
        <button onClick={() => void read.revoke(conversation)}>
          {read.rejected
            ? "Ask before page Read"
            : "Revoke page Read permission"}
        </button>
      )}
      {read.prompt && <ReadDecisionPrompt decide={read.decide} />}
      {read.failure && <p role="alert">{read.failure}</p>}
      {read.interrupted && (
        <button onClick={read.recover}>Retry interrupted response</button>
      )}
      {!read.prompt && read.operations.length > 0 && (
        <div role="group" aria-label="Recover browser results">
          <p>Browser operations do not block the current answer.</p>
          {read.operations.map((operation) => (
            <div key={`${operation.cursor}:${operation.calls[0].call_id}`}>
              <button onClick={() => read.retry(operation, false)}>
                Retry saved result delivery
              </button>
              <button onClick={() => read.retry(operation, true)}>
                Finish without rereading
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
