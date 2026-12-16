import { z } from "zod";
import recorded from "./docs-assistant-read-manifest.json";
import { credentialName, type JsonValue } from "./docs-assistant-links";
import {
  ReadOperationSchema,
  READ_MAX_DEPTH,
} from "./docs-assistant-read-contract";

const SchemaObject = z.record(z.string(), z.json());
const ParameterSchema = z
  .object({ name: z.string(), in: z.enum(["path", "query"]), schema: z.json() })
  .readonly();
const OperationSchema = z
  .strictObject({
    operation_id: ReadOperationSchema,
    path: z.string(),
    method: z.literal("get"),
    parameters: z.array(ParameterSchema).readonly(),
    response: z.json(),
  })
  .readonly();
const ManifestSchema = z
  .strictObject({
    version: z.literal(1),
    source: z.literal("https://api.whitepages.com/openapi.json"),
    source_sha256: z.string().regex(/^[0-9a-f]{64}$/),
    operations: z.array(OperationSchema).length(2).readonly(),
    schemas: z.record(z.string(), SchemaObject).readonly(),
  })
  .readonly();
export const readManifest = ManifestSchema.parse(recorded);
export type ReadManifestOperation = z.infer<typeof OperationSchema>;
export type ReadSchemaObject = Readonly<Record<string, JsonValue>>;
export type ReadSchemas = Readonly<Record<string, ReadSchemaObject>>;

export function schemaObject(
  value: JsonValue | undefined,
): ReadSchemaObject | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

export function resolveReadSchema(
  value: JsonValue,
  schemas: ReadSchemas,
  depth = 0,
): ReadSchemaObject | null {
  const object = schemaObject(value);
  if (!object || depth > READ_MAX_DEPTH) return null;
  if (typeof object.$ref !== "string") return object;
  const prefix = "#/components/schemas/";
  if (!object.$ref.startsWith(prefix)) return null;
  const target = schemas[object.$ref.slice(prefix.length)];
  if (!target || object.writeOnly === true || object.format === "password")
    return null;
  return resolveReadSchema(target, schemas, depth + 1);
}

export function sensitiveReadSchema(schema: ReadSchemaObject): boolean {
  return schema.writeOnly === true || schema.format === "password";
}

export function excludedReadField(
  name: string,
): "credential_field" | "url_field" | null {
  if (
    credentialName(name) ||
    /^(?:secret|token|refreshtoken|setcookie)$/i.test(name.replace(/[-_]/g, ""))
  )
    return "credential_field";
  return /(?:^|_)(?:url|uri|href)$|(?:Url|Uri|URL|URI)$/.test(name)
    ? "url_field"
    : null;
}

function alternatives(schema: ReadSchemaObject): readonly JsonValue[] | null {
  const variants = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(variants)) return variants;
  return Array.isArray(schema.type)
    ? schema.type.map((type) => ({ type }))
    : null;
}

function compatible(
  expectedValue: JsonValue,
  actualValue: JsonValue,
  actualSchemas: ReadSchemas,
  depth: number,
): boolean {
  if (depth > READ_MAX_DEPTH) return false;
  const expected = resolveReadSchema(expectedValue, readManifest.schemas);
  const actual = resolveReadSchema(actualValue, actualSchemas);
  if (!expected || !actual || sensitiveReadSchema(actual)) return false;
  const expectedVariants = alternatives(expected);
  const actualVariants = alternatives(actual);
  if (expectedVariants) {
    const nonNull = expectedVariants.filter(
      (variant) => schemaObject(variant)?.type !== "null",
    );
    const candidates = actualVariants ?? [actual];
    return (
      candidates.every((candidate) =>
        expectedVariants.some((variant) =>
          compatible(variant, candidate, actualSchemas, depth + 1),
        ),
      ) &&
      nonNull.every((variant) =>
        candidates.some((candidate) =>
          compatible(variant, candidate, actualSchemas, depth + 1),
        ),
      )
    );
  }
  if (actualVariants || actual.type !== expected.type) return false;
  if (expected.type === "array")
    return (
      expected.items !== undefined &&
      actual.items !== undefined &&
      compatible(expected.items, actual.items, actualSchemas, depth + 1)
    );
  if (expected.type !== "object")
    return ["string", "number", "integer", "boolean", "null"].includes(
      String(expected.type),
    );
  const fields = schemaObject(expected.properties);
  const current = schemaObject(actual.properties);
  return (
    !!fields &&
    !!current &&
    Object.entries(fields).every(
      ([name, field]) =>
        excludedReadField(name) !== null ||
        (Object.hasOwn(current, name) &&
          compatible(field, current[name], actualSchemas, depth + 1)),
    )
  );
}

const ObservedOperationSchema = z.object({
  operationId: z.string(),
  parameters: z.array(ParameterSchema),
  responses: z.object({
    "200": z.object({
      content: z.object({ "application/json": z.object({ schema: z.json() }) }),
    }),
  }),
});

export function approvedReadOperation(
  operation: unknown,
  schemas: unknown,
  path: string,
  method: string,
): ReadManifestOperation | null {
  const parsed = ObservedOperationSchema.safeParse(operation);
  const definitions = z.record(z.string(), SchemaObject).safeParse(schemas);
  if (!parsed.success || !definitions.success) return null;
  const approved = readManifest.operations.find(
    (item) => item.operation_id === parsed.data.operationId,
  );
  if (
    !approved ||
    approved.path !== path ||
    approved.method !== method ||
    parsed.data.parameters.length !== approved.parameters.length
  )
    return null;
  const inputsMatch = approved.parameters.every((expected) => {
    const actual = parsed.data.parameters.find(
      (item) => item.in === expected.in && item.name === expected.name,
    );
    return (
      !!actual &&
      compatible(expected.schema, actual.schema, definitions.data, 0)
    );
  });
  return inputsMatch &&
    compatible(
      approved.response,
      parsed.data.responses["200"].content["application/json"].schema,
      definitions.data,
      0,
    )
    ? approved
    : null;
}
