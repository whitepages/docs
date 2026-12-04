import type { ElementContent, Root, RootContent, Text } from "hast";
import type { PrefilledLink } from "./docs-assistant-links";

function replaceText(node: Text, known: ReadonlySet<string>): ElementContent[] {
  return node.value
    .split(/(\{\{prefilled_link:[0-9a-f-]+\}\})/g)
    .filter(Boolean)
    .map((value) =>
      known.has(value)
        ? {
            type: "element",
            tagName: "span",
            properties: { "data-prefilled-link": value },
            children: [],
          }
        : { type: "text", value },
    );
}

export function exampleLinksPlugin(links: readonly PrefilledLink[]) {
  const known = new Set(links.map((link) => link.placeholder));
  function visit(node: ElementContent): ElementContent[] {
    if (node.type === "text") return replaceText(node, known);
    if (
      node.type === "element" &&
      !["a", "code", "pre"].includes(node.tagName)
    ) {
      return [{ ...node, children: node.children.flatMap(visit) }];
    }
    return [node];
  }
  return () =>
    (tree: Root): Root => ({
      ...tree,
      children: tree.children.flatMap<RootContent>((node) =>
        node.type === "text" || node.type === "element" ? visit(node) : [node],
      ),
    });
}
