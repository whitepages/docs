# Permission-controlled query Read

Doc may inspect the visible request inputs and latest displayed response or error
for supported Phone Lookup and Person Search pages, only with customer permission.
Read never submits the playground, executes a query, or accesses authorization
headers, API-key storage, cookies or unrelated page state.

Use reviewed schema-derived fields, explicit omission markers and bounded UTF-8
snapshots. Preserve blank drafts, no-response and empty-response distinctions;
never expose free-text HTTP errors or unknown response fields automatically.

Offer deny, allow once, allow for conversation and revocation. Commit approval
before capture and exact snapshot bytes before delivery. Retain approved payloads
until matching durable acknowledgment or conversation expiry, whichever is first.
Retries deliver saved bytes; reloads and uncertain ownership never replay capture.

Keep the existing protocol and storage namespace compatible. New Read handoffs
use isolated v2 conversations, with page checks before and after permission.
Prepared example links stay inert and do not require Read permission.

The integration defaults off. Review projection, wire contracts, receipts and UI
as separate dependent units; enablement requires a separate rollout decision.
