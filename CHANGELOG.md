# Changelog

All notable changes to this project will be documented in this file.


## Bug Fixes

- Correct route path in og image handler by @KevinEdry
- **security:** Upgrade Next.js and React for CVE patches by @KevinEdry
- Update ESLint config for Next.js 16 flat config by @KevinEdry
- Update ESLint config for Next.js 16 flat config by @KevinEdry
- Use relative links in routes page to prevent double /docs prefix by @KevinEdry
- Correct relative link paths in routes page by @KevinEdry
- Update reference generation from openapi.json to be compatible for new namespaces by @lhagenWP
- Correct property v2 link destination by @lhagenWP
- Opengraph default image on link share by @lhagenWP in #6
- Correct API query parameters for person search by @KevinEdry in #8
- Align event and webhook guides with OpenAPI spec by @KevinEdry in #16
- Update support email from support@whitepages.com to api@whitepages.com by @KevinEdry
- **docs:** Set search API url to include basePath by @KevinEdry in #29
- Keep sidebar scrollbar always visible by @lhagenWP
- Scope amplitude device-ID cookie to .whitepages.com by @trichardswp in #35
- Disable keep_names in wrangler esbuild bundle by @trichardswp
- Move Amplitude inside body to fix prod hydration by @trichardswp
- Track Amplitude init with explicit flag by @trichardswp in #36
- Drop /docs prefix from walkthrough completion links by @lhagenWP
- Correct Claude Code and Cursor MCP install steps by @trichardswp in #46
- **docs:** Flatten optional anyOf in OpenAPI for cleaner type labels by @lhagenWP
- **docs:** Strip Pydantic auto-titles so renderer shows real types by @lhagenWP in #50
- Resolve /documentation and two dead reference links by @lhagenWP in #61
- Emit absolute URLs in llms.txt, llms-full.txt, sitemap by @lhagenWP in #64
- Untangle page titles from internal anchor text and metadata by @lhagenWP
- Patch fumadocs-openapi's invalid <div> nested in <p> by @lhagenWP
- Bump fumadocs-core/ui/openapi to fix a hydration bug by @lhagenWP in #69
- Accept generated operation keys in the docs corpus by @trichardswp in #75
- Supply docs chat preview settings during builds by @trichardswp

## Documentation

- Add contributing guide and update README by @KevinEdry
- Rename introduction to getting-started and reorganize sidebar by @KevinEdry
- Add trial API key signup guide with screenshots by @KevinEdry
- Add person search guides for age filtering and address search by @KevinEdry
- Add purchasing API and LLM docs links to sidebar by @KevinEdry
- Add purchasing API documentation by @KevinEdry
- Add search-by-radius guide by @lhagenWP
- Add documentation guides and reference for v2/property namespace by @lhagenWP in #4
- Clarify api behavior sections by @lhagenWP
- Add reverse phone lookup guide by @KevinEdry in #9
- Add MCP server integration guide by @KevinEdry in #10
- Add support and incident response reference page by @KevinEdry in #11
- Clarify webhook regions and remove v2 from property label by @KevinEdry
- Update banner copy to use 'live' instead of 'real-time' by @KevinEdry in #19
- Add fuzzy matching documentation for person search by @lhagenWP in #30
- **deed-feed:** Adding florida to supported regions
- **person-search:** Add pagination guide by @lhagenWP
- Note that pagination consumes additional usage credits by @trichardswp
- Surface changelog in navbar and note pagination cost by @trichardswp
- **refs:** Remove sdk stubs and clarify api key provisioning by @lhagenWP
- Update billing policy and document address id support by @trichardswp in #42
- **refs:** Add MCP breaking changes policy by @trichardswp in #47
- **mcp:** Add agentic guidance docs and integrator FAQ by @trichardswp in #49
- Document result_metadata on v2 person search by @lhagenWP
- Add V1 -> V2 migration guides for person and property by @lhagenWP
- Audit purchasing and trial-key pages, link 429s to pricing by @lhagenWP in #52
- Require related links when adding documentation pages by @trichardswp in #53
- Refresh property search example response by @lhagenWP in #54
- Expand mcp client setup and clarify tool surface by @trichardswp in #57
- **person-search:** Update response examples for truncation + field order by @lhagenWP
- **person-search:** Add age field, correct field order in all examples by @lhagenWP in #58
- Reflect fuzzy-match fallback, nullable-DOB age filter, strict_match by @lhagenWP
- **references:** Document the three 429s and upgrade_url by @lhagenWP in #60
- Replace exact DOB days with 00 in example payloads by @lhagenWP in #63
- Describe the property v2 match, limit and score changes by @lhagenWP
- Point the changelog banner at the current release by @lhagenWP in #65
- Document the phone lookup endpoint by @lhagenWP in #66
- Use fictitious data and make the phone reference reachable by @lhagenWP
- Regenerate reference pages from the cleaned spec by @lhagenWP in #67
- Name the product in the README and add an About section by @lhagenWP
- Reorder the left rail by usage priority by @lhagenWP
- Add a Phone Search guide, separate from Reverse Phone Lookup by @lhagenWP
- Add missing email, radius, and pagination parameters by @lhagenWP in #68
- Document the V3 property namespace by @lhagenWP in #70
- Announce the V3 property namespace in the changelog by @lhagenWP in #71
- Correct the V3 search claims and deprecate property V2 by @lhagenWP in #72
- Add the property-owners tool to the MCP tool list by @lhagenWP in #73

## Features

- Set up Fumadocs documentation site with Next.js by @KevinEdry
- Add Cloudflare Pages deployment with OpenNext by @KevinEdry
- Switch to notebook layout with top navigation by @KevinEdry
- Add UI components and utility helpers by @KevinEdry
- Add LLM text helper and docs content by @KevinEdry
- Add OpenAPI documentation generation by @KevinEdry
- Add documentation structure with tabs and sections by @KevinEdry
- Add navigation title component with theme-aware logo by @KevinEdry
- Add basePath config and restructure routing for proxy support by @KevinEdry
- Improve docs site with video embed, redirects, and API schema display by @KevinEdry
- Add robots.txt, sitemap, and validation command by @KevinEdry
- Add llms.txt route and update gitignore by @KevinEdry
- Add Amplitude analytics over docs to evaluate pageviews by @lhagenWP in #3
- Create DEPRECATED_TAGS variable, ingest in generation, generate by @lhagenWP in #5
- Add beginner-friendly first request guide by @KevinEdry in #7
- Add webhooks announcement banner by @KevinEdry in #12
- Add webhook guides and API reference pages by @KevinEdry in #13
- Add events API reference and guide pages by @KevinEdry in #14
- Add regions guide page with interactive search (#15) by @KevinEdry in #15
- Add webhook support indicators to regions and cross-links in webhook docs by @KevinEdry
- Add interactive webhook quickstart and fix region schemas by @KevinEdry in #17
- Add amplitude events to interactive components by @KevinEdry in #21
- Gate amplitude behind zaraz cookie consent by @KevinEdry in #23
- **nav:** Link logo to whitepages.com with Amplitude click tracking by @jakelauer27 in #22
- **docs:** Replace zaraz consent with cookie consent banner by @KevinEdry in #24
- **docs:** Add New York as a supported region
- **docs:** Migrate to v2 person API and improve data docs (#26) by @KevinEdry in #26
- Add changelog page and update banner by @lhagenWP
- Load GTM container on docs pages, gated by consent by @trichardswp in #37
- **amplitude:** Always init regardless of consent in #43
- Instrument ViewedAPIDocumentation with standardized properties by @nkotolenko-cpu in #44
- Sectional onboarding tester for first-request page by @lhagenWP
- **mcp:** Add doc facet frontmatter scheme and versioning IA by @trichardswp in #48
- Add documentation corpus generator by @trichardswp
- Add related links and rework the docs corpus generator by @trichardswp
- Emit a taxonomy block in the corpus catalog by @trichardswp
- Prefill API key in onboarding tester from ?token= URL param by @lhagenWP in #55
- Refresh header logo and product name to Whitepages Pro API by @lhagenWP in #56
- Add JSON-LD structured data to the docs layout by @lhagenWP
- Add opt-in Doc chat with conversation recall by @trichardswp in #74
- Retain isolated Doc conversation references by @trichardswp in #76
- Render inline prepared example chips by @trichardswp in #77
- Make Doc available by default and clarify its limitations by @trichardswp in #78
- Track Doc interactions in Amplitude by @trichardswp in #79
- Add reviewed browser Read snapshots by @trichardswp in #84
- Define asynchronous V1 browser tool contracts by @trichardswp in #85

## Miscellaneous

- Add git-cliff changelog and renovate dependency updates by @KevinEdry
- Update changelog by @github-actions[bot]
- Add UI dependencies for enhanced components by @KevinEdry
- Add CLI configuration for component paths by @KevinEdry
- Update changelog by @github-actions[bot]
- Update code style guidelines and cleanup by @KevinEdry
- Update changelog by @github-actions[bot]
- Add observability config and openapi script by @KevinEdry
- Add CI environment config and OpenAPI generation step by @KevinEdry
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Remove release-based grouping from changelog by @KevinEdry
- Update changelog by @github-actions[bot]
- Ignore generated CHANGELOG.md in prettier by @KevinEdry
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- **docs:** Standardize amplitude event names to WPAPIDocs convention (#20) by @KevinEdry in #20
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- **docs:** Rename Property Endpoints category to Property by @KevinEdry in #27
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Regenerate API reference files by @lhagenWP
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- **deps:** Bump next to 16.0.11 by @trichardswp
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Add dev environment and CI by @trichardswp
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- **references:** Regenerate from prod OpenAPI by @lhagenWP in #59
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]
- Update changelog by @github-actions[bot]

## Refactor

- **docs:** Improve openapi generator and migrate to v2 endpoints by @KevinEdry in #28

## Styling

- Apply Whitepages design system theme colors by @KevinEdry
- Update sidebar icons for guides section by @KevinEdry

## Testing

- Type openapi-transform fixtures as JsonValue by @trichardswp in #51

## Build

- Add Nix flake for the corpus build and dev shell by @trichardswp
- Pin bun2nix to a cached build to unbreak CI by @lhagenWP in #62

## Ci

- Add linting and formatting checks to deploy workflow by @KevinEdry
- Separate status checks + deploy github workflows by @lhagenWP in #2

