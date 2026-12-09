<p align="center">
  <img src="https://i.imgur.com/SoSJ7ye.png" alt="Whitepages" width="300" />
</p>

<h3 align="center">Whitepages Pro API Documentation</h3>

<p align="center">
  Official documentation for the Whitepages Pro API.<br />
  <a href="https://api.whitepages.com/docs">View Documentation</a>
</p>

<p align="center">
  <a href="https://god.gw.postman.com/run-collection/38340398-c9c1d404-1b4d-4465-9201-1286f9f890fe?action=collection%2Ffork&source=rip_markdown&collection-url=entityId%3D38340398-c9c1d404-1b4d-4465-9201-1286f9f890fe%26entityType%3Dcollection%26workspaceId%3Dd72854a7-b64f-444d-b8c7-12d52e990360"><img src="https://run.pstmn.io/button.svg" alt="Run In Postman" style="width: 128px; height: 32px;"></a>
</p>

---

## About the Whitepages Pro API

The Whitepages Pro API is a U.S. people and property data API. It returns phone
numbers, email addresses, current and historical addresses, property ownership,
and residents. The data comes from public and legal records.

Coverage is United States only, and coverage varies by record. The API is not an
FCRA-regulated product and is not intended for credit, underwriting, employment,
housing, or insurance decisions. See the [Terms of Service](https://www.whitepages.com/terms)
for full details, or contact [api@whitepages.com](mailto:api@whitepages.com) with questions.

## Development

### Prerequisites

- [Bun](https://bun.sh/) (recommended) or Node.js 18+

### Getting Started

```bash
# Install dependencies
bun install

# Start development server
bun run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the documentation.

### Generate API Reference

The API reference documentation is auto-generated from the OpenAPI spec:

```bash
bun run generate:openapi
```

This fetches the latest spec from `https://api.whitepages.com/openapi.json` and generates the MDX files.

## Documentation assistant

Doc is available on ordinary docs URLs without a query parameter. The launcher
starts minimized; click it to open the panel. Deployment and CI builds default
`NEXT_PUBLIC_DOCS_ASSISTANT_ENABLED` to `true` and
`NEXT_PUBLIC_DOCS_ASSISTANT_URL` to `https://api.whitepages.com`. Repository
variables with the same names override those defaults.

Set `NEXT_PUBLIC_DOCS_ASSISTANT_ENABLED` to `false` and rebuild to disable the
widget. Missing or invalid configuration also leaves it disabled. The gateway
URL must use HTTPS, or loopback HTTP for local development. These are public,
build-time inputs: never put a secret or private service address in the URL.
Legacy `docChat` query parameters no longer control visibility. The gateway keeps
its independent disable switch.

The panel sends a canonical page ID/path and literal question, with available
Amplitude user/session IDs in separate metadata fields. It does not send the
browser-held API key, cookies, or page inputs. Missing analytics do not block
chat. Minimizing preserves the current conversation and lets an active response
continue. Enter sends; Shift+Enter inserts a newline. Starter questions send their
literal text when clicked.

The browser remembers a versioned conversation index in localStorage, scoped to the
configured gateway origin: conversation IDs, active selection, and nullable
last-interaction epochs only. It stores no question/title text, transcript, API key,
analytics or browser-flow ID. Existing v1 single-ID storage migrates without
inventing activity time; a failed migration leaves its valid pointer intact.
On reload or a later docs visit, the gateway recalls the active history
without generating another answer. Sending is disabled until restoration finishes;
transient errors offer retry without forgetting the ID. Unknown or expired IDs
remove only that reference and reset to a fresh welcome. New conversation clears
the active selection, not older references or server history. There is no history
picker yet. Blocked storage leaves chat usable for the current page and shows a
notice; unsaved changes may revert on reload. Index mutations, including migration,
use an exclusive, gateway-scoped Web Lock shared by tabs on the docs origin. Lock
acquisition waits at most two seconds; unavailable/rejected locking disables writes,
not reading existing IDs or page-local chat. Pending writes are canceled when the
panel unmounts, and sending/New remain disabled until the current operation settles.

The ID is a bearer capability available to scripts on the docs origin; localStorage
is not an account or authentication boundary. Read-only recall does not renew
server retention. The browser hides known inactive conversations and recalled
content older than 30 days, using explicit submission times and server record
timestamps, never the time of recall. Unknown migrated activity remains eligible
for recall until server records supply a time. Client display filtering does not
change server retention; server expiry can make history unavailable earlier.
The initial conversation cannot be remembered until the gateway returns its ID on
completion. History selection UI, grants, interrupted-request recovery and
browser-action restoration remain subsequent work.

`just validate` checks generation, types, formatting, tests, and dependency pins.
For a self-contained browser smoke against a local fixture of the assistant's
public API:

```sh
just e2e
```

Install Playwright Chromium first, or supply an installed browser executable as
the argument. The smoke checks the real documentation UI, streaming, recall,
deployment enablement and mobile layout without an account, API key or live data call.
It does not establish behavior of a deployed service or model quality.

Corpus version 4 adds canonical, root-relative `page_url` fields. The browser
identity catalog uses the same generator. Corpus consumers must support this
version before loading the new output; older strict parsers reject the field.

## Prepared example links

Doc can attach optional link metadata to streamed text and recalled answers.
Known inline placeholders render as named chips. Hover or focus previews the
actual inputs, and clicking opens the prepared docs page in a new tab. Ordinary
Markdown links, code and unknown placeholders remain unchanged.

The version-one `prefill` URL payload applies only documented path/query values
through the existing playground controls. It leaves auth controls alone and never
submits a query. Analytics URL properties omit the payload. Backend rollout flags
remain separate from user permission and should stay off until this frontend ships.
See the [frontend contract](specs/inline-example-links.md).

## Project Structure

```
├── content/docs/
│   ├── documentation/     # Getting Started & Guides
│   └── references/        # API Reference & SDK docs
├── scripts/generators/    # OpenAPI doc generation
├── src/
│   ├── app/              # Next.js app router
│   ├── components/       # React components
│   └── lib/              # Utilities and configs
└── public/               # Static assets
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on code style, commit conventions, and how to submit changes.

## Tech Stack

- [Next.js](https://nextjs.org/) - React framework
- [Fumadocs](https://fumadocs.dev/) - Documentation framework
- [fumadocs-openapi](https://fumadocs.dev/docs/ui/openapi) - OpenAPI documentation generator
