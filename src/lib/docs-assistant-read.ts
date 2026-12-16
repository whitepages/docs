import { z } from "zod";
import {
  READ_RESULT_BYTES,
  ReadPageSchema,
  ReadResultSchema,
  serializeReadResult,
  utf8Bytes,
  type ReadOmission,
  type ReadPage,
  type ReadResult,
} from "./docs-assistant-read-contract";
import {
  readManifest,
  type ReadManifestOperation,
} from "./docs-assistant-read-manifest";
import {
  projectReadBody,
  sensitiveReadValue,
  uniqueOmissions,
} from "./docs-assistant-read-projection";

const DisplayedReadResultSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("none") }),
  z.strictObject({ type: z.literal("client_error") }),
  z.strictObject({
    type: z.literal("response"),
    status: z.number().int().min(100).max(599),
    media_type: z.string().max(256),
    body: z.instanceof(ArrayBuffer),
  }),
]);
export type DisplayedReadResult = z.infer<typeof DisplayedReadResultSchema>;
export type ReadValues = Readonly<
  Record<"path" | "query", Readonly<Record<string, unknown>>>
>;

function jsonBlock(value: unknown): string {
  const json = JSON.stringify(value);
  const longest = Math.max(
    2,
    ...(json.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = "`".repeat(longest + 1);
  return `${fence}json\n${json}\n${fence}`;
}

function readInput(value: unknown): {
  readonly value: unknown;
  readonly omissions: readonly ReadOmission[];
} {
  if (value === undefined)
    return { value: { state: "missing" }, omissions: [] };
  if (value === "") return { value: { state: "blank" }, omissions: [] };
  if (typeof value === "string" && sensitiveReadValue(value))
    return {
      value: { state: "omitted", reason: "sensitive_marker" },
      omissions: ["sensitive_marker"],
    };
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return { value: { state: "value", value }, omissions: [] };
  }
  return {
    value: { state: "omitted", reason: "unsupported_type" },
    omissions: ["unsupported_type"],
  };
}

function requestSection(
  operation: ReadManifestOperation,
  values: ReadValues,
): { readonly markdown: string; readonly omissions: readonly ReadOmission[] } {
  const inputs = operation.parameters.map(({ name, in: location }) => ({
    name: `${location}.${name}`,
    input: readInput(
      Object.hasOwn(values[location], name)
        ? values[location][name]
        : undefined,
    ),
  }));
  return {
    markdown: `## Current request\nGET ${operation.path}\n${jsonBlock(Object.fromEntries(inputs.map(({ name, input }) => [name, input.value])))}`,
    omissions: uniqueOmissions(inputs.flatMap(({ input }) => input.omissions)),
  };
}

function errorClassification(status: number): string {
  switch (status) {
    case 400:
      return "bad_request";
    case 401:
    case 403:
      return "authentication_failed";
    case 422:
      return "unprocessable_request";
    case 429:
      return "request_limited";
    default:
      return status >= 500 ? "server_error" : "http_error";
  }
}

type ResultSection = {
  readonly markdown: string;
  readonly omissions: readonly ReadOmission[];
};
function resultSection(
  operation: ReadManifestOperation,
  result: DisplayedReadResult,
  omitBody: boolean,
): ResultSection {
  if (result.type === "none") return { markdown: "no_response", omissions: [] };
  if (result.type === "client_error")
    return {
      markdown:
        "client_error: The page could not complete the request; displayed error detail omitted.",
      omissions: ["error_detail"],
    };
  if (result.status < 200 || result.status >= 300)
    return {
      markdown: `http_response: HTTP ${result.status}\n${errorClassification(result.status)}\nbody_state: omitted_error_detail`,
      omissions: ["error_detail"],
    };
  const status = `http_response: HTTP ${result.status}`;
  if (result.body.byteLength === 0)
    return { markdown: `${status}\nbody_state: empty`, omissions: [] };
  const mediaType = result.media_type.split(";")[0].trim().toLowerCase();
  const projected = omitBody
    ? ({ status: "omitted", reason: "body_too_large" } as const)
    : !(
          mediaType === "application/json" ||
          /^application\/[a-z0-9.+-]+\+json$/.test(mediaType)
        )
      ? ({ status: "omitted", reason: "unsupported_type" } as const)
      : projectReadBody(result.body, operation.response);
  return projected.status === "omitted"
    ? {
        markdown: `${status}\nbody_state: omitted (${projected.reason})`,
        omissions: [projected.reason],
      }
    : {
        markdown: `${status}\nbody_state: json\n${jsonBlock(projected.value)}`,
        omissions: projected.omissions,
      };
}

function executed(
  page: ReadPage,
  request: ResultSection,
  result: ResultSection,
): ReadResult {
  return {
    version: 1,
    outcome: "executed",
    page,
    markdown: `Safe projection; the latest displayed result may precede current input edits.\n\n${request.markdown}\n\n## Latest displayed result\n${result.markdown}`,
    omissions: uniqueOmissions([...request.omissions, ...result.omissions]),
  };
}

function failure(
  page: ReadPage | null,
  reason: "snapshot_too_large" | "invalid_snapshot" | "unsupported_page",
): ReadResult {
  return {
    version: 1,
    outcome: reason === "unsupported_page" ? "unsupported" : "failed",
    page,
    reason,
  };
}

export function captureReadSnapshot(
  page: ReadPage,
  values: ReadValues,
  displayed: DisplayedReadResult,
): string {
  const validPage = ReadPageSchema.safeParse(page);
  if (!validPage.success)
    return serializeReadResult(failure(null, "invalid_snapshot"));
  const operation = readManifest.operations.find(
    (entry) => entry.operation_id === validPage.data.operation_id,
  );
  if (!operation)
    return serializeReadResult(failure(validPage.data, "unsupported_page"));
  try {
    const result = DisplayedReadResultSchema.parse(displayed);
    const request = requestSection(operation, values);
    if (utf8Bytes(request.markdown) > READ_RESULT_BYTES)
      return serializeReadResult(failure(validPage.data, "snapshot_too_large"));
    const full = executed(
      validPage.data,
      request,
      resultSection(operation, result, false),
    );
    if (ReadResultSchema.safeParse(full).success)
      return serializeReadResult(full);
    const withoutBody = executed(
      validPage.data,
      request,
      resultSection(operation, result, true),
    );
    return ReadResultSchema.safeParse(withoutBody).success
      ? serializeReadResult(withoutBody)
      : serializeReadResult(failure(validPage.data, "snapshot_too_large"));
  } catch {
    return serializeReadResult(failure(validPage.data, "invalid_snapshot"));
  }
}
