import Ajv2020 from "ajv/dist/2020";
import { z } from "zod";
import {
  credentialName,
  readPrefill,
  type JsonValue,
} from "./docs-assistant-links";

const ParameterSchema = z
  .object({
    name: z.string(),
    in: z.enum(["path", "query"]),
    schema: z.union([z.boolean(), z.record(z.string(), z.json())]),
  })
  .readonly();
export type PrefillParameter = z.infer<typeof ParameterSchema>;
export interface PrefillField {
  readonly location: "path" | "query";
  readonly name: string;
  readonly value: JsonValue | undefined;
}
export type PrefillPlan =
  | { readonly status: "absent" }
  | { readonly status: "invalid" }
  | { readonly status: "ready"; readonly fields: readonly PrefillField[] };

export function prefillParameters(value: unknown): readonly PrefillParameter[] {
  const parsed = z.array(ParameterSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

function sensitiveSchema(schema: JsonValue): boolean {
  if (Array.isArray(schema)) return schema.some(sensitiveSchema);
  if (schema && typeof schema === "object") {
    return (
      schema.writeOnly === true ||
      schema.format === "password" ||
      Object.values(schema).some(sensitiveSchema)
    );
  }
  return false;
}

export function planPrefill(
  address: string,
  parameters: readonly PrefillParameter[],
): PrefillPlan {
  const payload = readPrefill(address);
  if (payload.status !== "ready") return payload;
  const available = parameters.filter(
    (parameter) =>
      !credentialName(parameter.name) && !sensitiveSchema(parameter.schema),
  );
  const validator = new Ajv2020({
    strict: false,
    validateFormats: false,
    validateSchema: false,
  });
  try {
    for (const location of ["path", "query"] as const) {
      for (const [name, value] of Object.entries(payload.inputs[location])) {
        const parameter = available.find(
          (parameter) => parameter.in === location && parameter.name === name,
        );
        if (!parameter || !validator.validate(parameter.schema, value))
          return { status: "invalid" };
      }
    }
  } catch {
    return { status: "invalid" };
  }
  return {
    status: "ready",
    fields: available.map((parameter) => ({
      location: parameter.in,
      name: parameter.name,
      value: Object.hasOwn(payload.inputs[parameter.in], parameter.name)
        ? (payload.inputs[parameter.in][parameter.name] ?? undefined)
        : undefined,
    })),
  };
}
