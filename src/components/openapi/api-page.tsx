import { openapi } from "@/lib/openapi";
import { createAPIPage } from "fumadocs-openapi/ui";
import client from "./api-page.client";
import type { ComponentProps } from "react";
import { PrefillProvider } from "./prefill";
import { prefillParameters } from "@/lib/docs-assistant-prefill";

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
  return (
    <PrefillProvider
      key={`${operation.path}:${operation.method}`}
      parameters={prefillParameters(definitions)}
    >
      <DefaultAPIPage {...props} />
    </PrefillProvider>
  );
}
