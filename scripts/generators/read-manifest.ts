import { createHash } from "node:crypto";
import { z } from "zod";

const source = "https://api.whitepages.com/openapi.json";
const expected = Bun.argv[2];
if (!expected || !/^[a-f0-9]{64}$/.test(expected)) {
  throw new Error(
    "Supply the reviewed OpenAPI SHA-256 to generate the Read manifest",
  );
}
const response = await fetch(source, { credentials: "omit" });
if (!response.ok) throw new Error("Public OpenAPI unavailable");
const bytes = await response.arrayBuffer();
const hash = createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
if (hash !== expected)
  throw new Error("Public OpenAPI differs from the reviewed hash");
const objectSchema = z.record(z.string(), z.json());
const document = z
  .object({
    paths: z.record(z.string(), z.object({ get: objectSchema.optional() })),
    components: z.object({ schemas: z.record(z.string(), objectSchema) }),
  })
  .parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
const keywords = new Set([
  "$ref",
  "type",
  "properties",
  "items",
  "anyOf",
  "oneOf",
  "format",
  "writeOnly",
  "enum",
  "required",
]);
type Json = z.infer<ReturnType<typeof z.json>>;
function projectSchema(value: Json): Json {
  if (Array.isArray(value)) return value.map(projectSchema);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => keywords.has(key))
      .map(([key, item]) => [
        key,
        key === "properties" &&
        item &&
        typeof item === "object" &&
        !Array.isArray(item)
          ? Object.fromEntries(
              Object.entries(item).map(([name, field]) => [
                name,
                projectSchema(field),
              ]),
            )
          : projectSchema(item),
      ]),
  );
}
function references(value: Json): readonly string[] {
  if (Array.isArray(value)) return value.flatMap(references);
  if (!value || typeof value !== "object") return [];
  if (typeof value.$ref === "string") {
    if (!value.$ref.startsWith("#/components/schemas/"))
      throw new Error("Nonlocal schema reference");
    return [value.$ref.slice("#/components/schemas/".length)];
  }
  return Object.values(value).flatMap(references);
}
function closure(
  names: readonly string[],
  known: Readonly<Record<string, Json>> = {},
): Readonly<Record<string, Json>> {
  const pending = [...new Set(names)].filter(
    (name) => !Object.hasOwn(known, name),
  );
  if (pending.length === 0) return known;
  const added = Object.fromEntries(
    pending.map((name) => {
      const schema = document.components.schemas[name];
      if (!schema) throw new Error("Unresolved local schema");
      return [name, projectSchema(schema)];
    }),
  );
  return closure(Object.values(added).flatMap(references), {
    ...known,
    ...added,
  });
}
const parameterSchema = z.object({
  name: z.string(),
  in: z.enum(["path", "query"]),
  schema: z.json(),
});
const operations = ["/v2/phone/{phone}", "/v2/person/"].map((path) => {
  const operation = document.paths[path]?.get;
  if (!operation) throw new Error("Reviewed operation missing");
  const parsed = z
    .object({
      operationId: z.string(),
      parameters: z.array(parameterSchema),
      responses: z.object({
        "200": z.object({
          content: z.object({
            "application/json": z.object({ schema: z.json() }),
          }),
        }),
      }),
    })
    .parse(operation);
  return {
    operation_id: parsed.operationId,
    path,
    method: "get",
    parameters: parsed.parameters.map((parameter) => ({
      ...parameter,
      schema: projectSchema(parameter.schema),
    })),
    response: projectSchema(
      parsed.responses["200"].content["application/json"].schema,
    ),
  };
});
const manifest = {
  version: 1,
  source,
  source_sha256: hash,
  operations,
  schemas: closure(
    operations
      .flatMap((operation) => [
        operation.response,
        ...operation.parameters.map((parameter) => parameter.schema),
      ])
      .flatMap(references),
  ),
};
await Bun.write(
  new URL("../../src/lib/docs-assistant-read-manifest.json", import.meta.url),
  JSON.stringify(manifest, null, 2) + "\n",
);
