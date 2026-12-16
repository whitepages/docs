import { openapi } from "@/lib/openapi";
import { createAPIPage } from "fumadocs-openapi/ui";
import client from "./api-page.client";
import type { ComponentProps } from "react";
import { PrefillProvider } from "./prefill";
import { prefillParameters } from "@/lib/docs-assistant-prefill";
import { approvedReadOperation } from "@/lib/docs-assistant-read-manifest";
import { ReadPageProvider } from "./read";

const DefaultAPIPage = createAPIPage(openapi, {
  client,
  generateTypeScriptSchema: false,
  showResponseSchema: true,
  schemaUI: {
    showExample: true,
  },
});

export async function APIPage(props: ComponentProps<typeof DefaultAPIPage>) {
  const operation =
    props.operations?.length === 1 ? props.operations[0] : undefined;
  if (!operation) return <DefaultAPIPage {...props} />;
  const schema =
    typeof props.document === "string"
      ? await openapi.getSchema(props.document)
      : props.document;
  const parameters =
    schema.dereferenced.paths?.[operation.path]?.[operation.method]
      ?.parameters ?? [];
  const definitions = parameters
    .filter((parameter) => parameter.in === "path" || parameter.in === "query")
    .map((parameter) => ({
      name: parameter.name,
      in: parameter.in,
      schema: parameter.schema ?? true,
    }));
  const page = <DefaultAPIPage {...props} />;
  const read =
    process.env.NEXT_PUBLIC_DOCS_ASSISTANT_COMBINED_READ_ENABLED === "true"
      ? approvedReadOperation(
          schema.dereferenced.paths?.[operation.path]?.[operation.method],
          schema.dereferenced.components?.schemas ?? {},
          operation.path,
          operation.method,
        )
      : null;
  return (
    <PrefillProvider
      key={`${operation.path}:${operation.method}`}
      parameters={prefillParameters(definitions)}
    >
      {read ? (
        <ReadPageProvider operation={read}>{page}</ReadPageProvider>
      ) : (
        page
      )}
    </PrefillProvider>
  );
}
