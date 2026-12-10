# Documentation frontend architecture

Next.js renders the MDX documentation with Fumadocs. The OpenAPI pages use the
published API schema, not a hand-maintained parameter catalog. The Doc panel calls
the chatbot gateway for streamed answers and conversation recall.

## Chat interaction analytics

Doc uses the existing Amplitude client to send `WPDocsChatbotInteraction` with
one custom property, `EventType`: `open`, `minimize`, `message`,
`new_conversation`, `retry_recall`, `follow_link` or `follow_prefilled_link`.
Message events count accepted send attempts, including starter questions, not
responses or keystrokes. Link events count primary and middle-button activation,
not hover or focus. Passive rendering and recall do not emit interaction events.

The event adds no message text, conversation IDs, link labels, URLs or prepared
inputs. Existing SDK identity and redacted page context still apply. Tracking is
nonblocking; an analytics failure must not prevent chat or link navigation.

## Prepared examples

The gateway supplies optional typed link metadata alongside assistant text. A
Markdown transform replaces only known inline placeholders with chips; customer
text, code and ordinary links are not interpreted as prepared examples. Labels
and hover previews render as text. Missing or invalid metadata leaves plain text.

On a prepared page, a small adapter passes the operation's path/query definitions
to the playground. It checks the URL payload before changing known fields through
Fumadocs OpenAPI 10.10.3's public controller hook. Authentication controls and the
submit path remain owned by the existing playground. The adapter never reads a
key or triggers a request. Users can edit values normally after prefill.

Example inputs remain in the URL/history by contract. URL analytics redacts the
`prefill` parameter, including SDK-provided previous-page and attribution URLs.
The [feature contract](specs/inline-example-links.md) defines the wire behavior and
its focused tests. Backend enablement follows deployment of the frontend.
