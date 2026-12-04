import Markdown from "react-markdown";
import { ExampleChip } from "./example-chip";
import { exampleLinksPlugin } from "@/lib/docs-assistant-link-markdown";
import type { PrefilledLink } from "@/lib/docs-assistant-links";

export function AssistantAnswer({
  content,
  links = [],
}: {
  readonly content: string;
  readonly links?: readonly PrefilledLink[];
}) {
  return (
    <Markdown
      skipHtml
      rehypePlugins={[exampleLinksPlugin(links)]}
      allowedElements={[
        "p",
        "a",
        "strong",
        "em",
        "code",
        "pre",
        "ul",
        "ol",
        "li",
        "blockquote",
        "h3",
        "h4",
        "hr",
        "br",
        "span",
      ]}
      components={{
        span: ({ node, children }) => {
          const placeholder = node?.properties["data-prefilled-link"];
          const link =
            typeof placeholder === "string"
              ? links.find((link) => link.placeholder === placeholder)
              : undefined;
          return link ? <ExampleChip link={link} /> : <span>{children}</span>;
        },
        a: ({ children, href }) => (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ),
      }}
    >
      {content}
    </Markdown>
  );
}
