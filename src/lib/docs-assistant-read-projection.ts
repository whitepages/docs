import { z } from "zod";
import type { JsonValue } from "./docs-assistant-links";
import {
  READ_BODY_BYTES,
  READ_MAX_DEPTH,
  READ_MAX_NODES,
  type ReadOmission,
} from "./docs-assistant-read-contract";
import {
  excludedReadField,
  readManifest,
  resolveReadSchema,
  schemaObject,
  sensitiveReadSchema,
} from "./docs-assistant-read-manifest";

export type ReadProjection =
  | {
      readonly status: "ready";
      readonly value: JsonValue;
      readonly omissions: readonly ReadOmission[];
    }
  | { readonly status: "omitted"; readonly reason: ReadOmission };

type Projected =
  | {
      readonly status: "value";
      readonly value: JsonValue;
      readonly omissions: readonly ReadOmission[];
    }
  | { readonly status: "omit"; readonly reason: ReadOmission }
  | { readonly status: "mismatch" };

export function sensitiveReadValue(value: string): boolean {
  return /\b(?:authorization|x-api-key|api[\s_-]*key|password|secret|access[\s_-]*token|refresh[\s_-]*token)\b\s*[:=]|\bbearer\s+\S+/i.test(
    value,
  );
}

export function uniqueOmissions(
  values: readonly ReadOmission[],
): readonly ReadOmission[] {
  return [...new Set(values)].sort();
}

function visitedNodes(value: unknown, depth = 0): number {
  if (depth > READ_MAX_DEPTH)
    throw new Error("Read JSON exceeds traversal depth");
  const children = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? Object.values(value)
      : [];
  return children.reduce((count, child) => {
    const next = count + visitedNodes(child, depth + 1);
    if (next > READ_MAX_NODES)
      throw new Error("Read JSON exceeds traversal budget");
    return next;
  }, 1);
}

function scalar(value: JsonValue, type: JsonValue | undefined): Projected {
  const valid =
    type === "null"
      ? value === null
      : type === "integer"
        ? typeof value === "number" && Number.isInteger(value)
        : type === "number"
          ? typeof value === "number" && Number.isFinite(value)
          : type === "string"
            ? typeof value === "string"
            : type === "boolean" && typeof value === "boolean";
  if (!valid) return { status: "mismatch" };
  if (typeof value === "string" && sensitiveReadValue(value))
    return { status: "omit", reason: "sensitive_marker" };
  return { status: "value", value, omissions: [] };
}

function projectObject(
  value: JsonValue,
  fields: Readonly<Record<string, JsonValue>>,
  required: JsonValue | undefined,
  depth: number,
): Projected {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { status: "mismatch" };
  if (
    Array.isArray(required) &&
    required.some(
      (name) =>
        typeof name !== "string" ||
        (!excludedReadField(name) && !Object.hasOwn(value, name)),
    )
  )
    return { status: "mismatch" };
  const projected = Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, item]) => {
      const excluded = excludedReadField(name);
      const result: Projected = excluded
        ? { status: "omit", reason: excluded }
        : !Object.hasOwn(fields, name)
          ? { status: "omit", reason: "unknown_field" }
          : projectNode(item, fields[name], depth + 1);
      return { name, result };
    });
  if (projected.some(({ result }) => result.status === "mismatch"))
    return { status: "mismatch" };
  return {
    status: "value",
    value: Object.fromEntries(
      projected.flatMap(({ name, result }) =>
        result.status === "value" ? [[name, result.value]] : [],
      ),
    ),
    omissions: uniqueOmissions(
      projected.flatMap(({ result }) =>
        result.status === "omit"
          ? [result.reason]
          : result.status === "value"
            ? result.omissions
            : [],
      ),
    ),
  };
}

function projectArray(
  value: JsonValue,
  items: JsonValue,
  depth: number,
): Projected {
  if (!Array.isArray(value)) return { status: "mismatch" };
  const projected = value.map((item) => projectNode(item, items, depth + 1));
  if (projected.some((result) => result.status === "mismatch"))
    return { status: "mismatch" };
  return {
    status: "value",
    value: projected.flatMap((result) =>
      result.status === "value" ? [result.value] : [],
    ),
    omissions: uniqueOmissions(
      projected.flatMap((result) =>
        result.status === "omit"
          ? [result.reason]
          : result.status === "value"
            ? result.omissions
            : [],
      ),
    ),
  };
}

function projectNode(
  value: JsonValue,
  definition: JsonValue,
  depth: number,
): Projected {
  if (depth > READ_MAX_DEPTH) return { status: "mismatch" };
  const schema = resolveReadSchema(definition, readManifest.schemas);
  if (!schema) return { status: "mismatch" };
  if (sensitiveReadSchema(schema))
    return { status: "omit", reason: "credential_field" };
  const variants = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(variants))
    return (
      variants
        .map((variant) => projectNode(value, variant, depth))
        .find((result) => result.status !== "mismatch") ?? {
        status: "mismatch",
      }
    );
  if (schema.type === "object") {
    const fields = schemaObject(schema.properties);
    return fields
      ? projectObject(value, fields, schema.required, depth)
      : { status: "mismatch" };
  }
  if (schema.type === "array")
    return schema.items === undefined
      ? { status: "mismatch" }
      : projectArray(value, schema.items, depth);
  return scalar(value, schema.type);
}

export function projectReadBody(
  body: ArrayBuffer,
  definition: JsonValue,
): ReadProjection {
  if (body.byteLength > READ_BODY_BYTES)
    return { status: "omitted", reason: "body_too_large" };
  let value: JsonValue;
  try {
    const decoded: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(body),
    );
    visitedNodes(decoded);
    value = z.json().parse(decoded);
  } catch {
    return { status: "omitted", reason: "invalid_json" };
  }
  const projected = projectNode(value, definition, 0);
  if (projected.status === "mismatch")
    return { status: "omitted", reason: "projection_mismatch" };
  if (projected.status === "omit")
    return { status: "omitted", reason: projected.reason };
  return {
    status: "ready",
    value: projected.value,
    omissions: projected.omissions,
  };
}
