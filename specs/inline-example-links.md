# Inline prepared examples

Render prepared documentation examples as inline chips using client-visible link
metadata.

## Outcome

Doc chooses a short example name and inserts the tool's
`{{prefilled_link:<uuid>}}` placeholder into its answer. The browser replaces a
known placeholder with an inline chip. Hover or keyboard focus previews the actual
path/query inputs. Clicking opens the prepared documentation page; it never submits
a query or requests permission.

## Contract

- Consume optional `links` on `assistant_text` events, including empty-text
  metadata frames, and on recalled assistant records. Older replies still work.
- Keep metadata with its answer. Duplicate placeholders reuse metadata, not extra
  standalone cards. Never interpret customer text, code blocks or ordinary
  Markdown links as placeholders.
- Use the bot's `label` as plain text. Unknown placeholders and invalid metadata
  remain plain text; one invalid link must not discard the answer.
- URLs are canonical root-relative docs URLs, with one version-one `prefill` JSON
  query parameter. Do not prefix `/docs` twice or decode values twice.
- Check payload version, the 4096-byte URL bound and the current operation's
  documented parameter names/types before applying anything. Never accept auth,
  cookie, header or body sections. Unsupported payloads leave controls unchanged.
- Apply only path/query fields through Fumadocs OpenAPI 10.10.3's public controller
  API, preserving its default controls. Omitted fields become blank; nullable nulls
  clear controls. Do not touch authentication fields or dispatch a request.
- Preserve ordinary safe Markdown links and existing conversation restoration.
- Strip `prefill` from analytics URL properties, including the initial page view
  and SDK-enriched previous-page URLs. Keep ordinary URL tracking unchanged.

## Implementation boundary

Reuse the operation's existing OpenAPI schemas, not a new corpus format or a
second parameter catalog. The server passes only path/query parameter definitions
to the playground adapter. The adapter never reads browser-held credentials.
Keep backend rollout settings off until this frontend is deployed.

## Proof

Use focused Bun parser, rendering and adapter tests plus the existing validation
recipes. Cover streamed metadata, recall, duplicate/unknown markers, unsafe URLs,
reserved characters, malformed payloads, field allowlists and no submit callback.
The phone fixture is a sanitized sample of client-visible metadata, using the
published phone-operation schema and a synthetic 555 number. A Fumadocs integration
check also exercises the pinned schema processor. No new browser-test suite is part of
this change.

This change renders example links only. Browser automation is out of scope.
