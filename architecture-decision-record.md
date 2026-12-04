# Documentation frontend decisions

## Render prepared examples from separate metadata

The model chooses the short chip label and an inline position, but a gateway tool
owns the URL and input metadata. Only placeholders with matching valid metadata
become chips. This preserves safe Markdown and prevents prose from registering
arbitrary browser actions.

Use the pinned Fumadocs public controller and panel hooks instead of DOM selectors
or replacing the request form. The adapter depends on that library's default-value
initialization order, so it applies prepared values after initialization without
locking later user edits. Upgrades must retain that behavior.

Keep the existing analytics events while stripping the new payload from URL
properties. Wrap the existing SDK URL-enrichment plugin rather than silently
removing its ordinary page/referrer data.
