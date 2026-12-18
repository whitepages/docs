import {
  readManifest,
  resolveReadSchema,
  schemaObject,
} from "./docs-assistant-read-manifest";
import type { JsonValue } from "./docs-assistant-links";
import type { ReadOperation, ReadPage } from "./docs-assistant-read-contract";

export function readOperation(id: ReadOperation = "get_phone_by_number_v2") {
  const operation = readManifest.operations.find(
    (item) => item.operation_id === id,
  );
  if (!operation) throw new Error("Missing test operation");
  return operation;
}
export function observedOperation(
  id: ReadOperation = "get_phone_by_number_v2",
) {
  const operation = readOperation(id);
  return {
    operationId: id,
    parameters: operation.parameters,
    responses: {
      "200": {
        content: { "application/json": { schema: operation.response } },
      },
    },
  };
}
export const phonePage: ReadPage = {
  expected_page_url:
    "https://docs.example.test/docs/references/phone-v2/get_phone_by_number_v2",
  path: "/docs/references/phone-v2/get_phone_by_number_v2",
  doc_id: "phone-reference",
  operation_id: "get_phone_by_number_v2",
};
export const personPage: ReadPage = {
  expected_page_url:
    "https://docs.example.test/docs/references/person-v2/search_person_by_name_phone_or_address_v2",
  path: "/docs/references/person-v2/search_person_by_name_phone_or_address_v2",
  doc_id: "person-reference",
  operation_id: "search_person_by_name_phone_or_address_v2",
};
export function jsonBytes(value: unknown): ArrayBuffer {
  return new TextEncoder().encode(JSON.stringify(value)).buffer;
}
export function minimumReadValue(definition: JsonValue): JsonValue {
  const schema = resolveReadSchema(definition, readManifest.schemas);
  if (!schema) throw new Error("Missing fixture schema");
  const variants = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(variants))
    return minimumReadValue(
      variants.find((item) => schemaObject(item)?.type === "null") ??
        variants[0],
    );
  if (Array.isArray(schema.enum) && schema.enum.length > 0)
    return schema.enum[0];
  switch (schema.type) {
    case "null":
      return null;
    case "array":
      return [];
    case "object": {
      const fields = schemaObject(schema.properties);
      if (!fields || !Array.isArray(schema.required))
        throw new Error("Fixture requires declared properties");
      return Object.fromEntries(
        schema.required.map((name) => {
          if (typeof name !== "string" || !fields[name])
            throw new Error("Missing required fixture field");
          return [name, minimumReadValue(fields[name])];
        }),
      );
    }
    case "boolean":
      return false;
    case "number":
    case "integer":
      return 1;
    default:
      return "example";
  }
}
export function phoneBody(): JsonValue {
  return minimumReadValue(readOperation().response);
}
