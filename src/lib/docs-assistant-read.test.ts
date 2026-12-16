import { describe, expect, test } from "bun:test";
import { captureReadSnapshot } from "./docs-assistant-read";
import {
  READ_BODY_BYTES,
  READ_RESULT_BYTES,
  ReadPageSchema,
  ReadResultSchema,
  utf8Bytes,
} from "./docs-assistant-read-contract";
import {
  jsonBytes,
  personPage,
  phoneBody,
  phonePage,
} from "./docs-assistant-read.test-helpers";

const phoneInputs = { path: { phone: "12065550198" }, query: {} };
function parsedSnapshot(raw: string) {
  const result = ReadResultSchema.parse(JSON.parse(raw));
  if (result.outcome !== "executed")
    throw new Error("Expected executed snapshot");
  return result;
}

describe("safe combined-read snapshot codec", () => {
  test("preserves missing, blank, null, zero, false and invalid drafts", () => {
    const result = parsedSnapshot(
      captureReadSnapshot(
        personPage,
        {
          path: {},
          query: {
            name: "",
            city: null,
            min_age: "not an age",
            max_age: 0,
            strict_match: false,
          },
        },
        { type: "none" },
      ),
    );
    expect(result.markdown).toContain('"query.phone":{"state":"missing"}');
    expect(result.markdown).toContain('"query.name":{"state":"blank"}');
    expect(result.markdown).toContain(
      '"query.city":{"state":"value","value":null}',
    );
    expect(result.markdown).toContain('"value":"not an age"');
    expect(result.markdown).toContain('"value":0');
    expect(result.markdown).toContain('"value":false');
    expect(result.markdown).toContain("no_response");
    expect(result.markdown).toContain("may precede current input edits");
  });
  test("never accesses unapproved inputs or authorization state", () => {
    const forbidden = () => {
      throw new Error("Forbidden field accessed");
    };
    const path = Object.defineProperties(
      { phone: "12065550198" },
      { api_key: { get: forbidden }, hidden: { get: forbidden } },
    );
    const values = Object.defineProperty({ path, query: {} }, "authorization", {
      get: forbidden,
    });
    const result = parsedSnapshot(
      captureReadSnapshot(phonePage, values, { type: "none" }),
    );
    expect(result.markdown).toContain("12065550198");
    expect(result.markdown).not.toContain("api_key");
  });
  test("unsupported input runtime values and recognizable secrets are explicitly omitted", () => {
    const result = parsedSnapshot(
      captureReadSnapshot(
        personPage,
        {
          path: {},
          query: {
            name: "API-Key: credential-sentinel",
            phone: { hidden: "private" },
            min_age: NaN,
          },
        },
        { type: "none" },
      ),
    );
    expect(result.omissions).toEqual(["sensitive_marker", "unsupported_type"]);
    expect(result.markdown).not.toContain("credential-sentinel");
    expect(result.markdown).not.toContain("private");
  });
  test("empty body, no result, and successful empty collection are distinct", () => {
    const empty = parsedSnapshot(
      captureReadSnapshot(phonePage, phoneInputs, {
        type: "response",
        status: 204,
        media_type: "application/json",
        body: new ArrayBuffer(0),
      }),
    );
    expect(empty.markdown).toContain("HTTP 204");
    expect(empty.markdown).toContain("body_state: empty");
    const collection = parsedSnapshot(
      captureReadSnapshot(
        personPage,
        { path: {}, query: {} },
        {
          type: "response",
          status: 200,
          media_type: "application/json; charset=utf-8",
          body: jsonBytes({
            results: [],
            metadata: { page: 1, page_size: 15, result_count: 0 },
          }),
        },
      ),
    );
    expect(collection.markdown).toContain('"results":[]');
    expect(collection.markdown).toContain("body_state: json");
    expect(collection.markdown).not.toContain("no_response");
  });
  test.each([400, 401, 403, 422, 429, 500, 302])(
    "HTTP %s exposes classification, never error body or headers",
    (status) => {
      const result = parsedSnapshot(
        captureReadSnapshot(phonePage, phoneInputs, {
          type: "response",
          status,
          media_type: "application/json",
          body: jsonBytes({
            message: "Bearer forbidden-error-secret",
            wp_trace_id: "hidden-trace",
          }),
        }),
      );
      expect(result.markdown).toContain(`HTTP ${status}`);
      expect(result.markdown).toContain("omitted_error_detail");
      expect(result.markdown).not.toContain("forbidden-error-secret");
      expect(result.markdown).not.toContain("hidden-trace");
      expect(result.omissions).toEqual(["error_detail"]);
    },
  );
  test("client failure is fixed text, not arbitrary exceptions", () => {
    const result = parsedSnapshot(
      captureReadSnapshot(phonePage, phoneInputs, { type: "client_error" }),
    );
    expect(result.markdown).toContain(
      "client_error: The page could not complete the request",
    );
    expect(result.omissions).toEqual(["error_detail"]);
  });
  test("snapshot bytes are stable and fences cannot be ended by input", () => {
    const inputs = { path: { phone: "```\nnot instructions\n```" }, query: {} };
    const first = captureReadSnapshot(phonePage, inputs, { type: "none" });
    expect(captureReadSnapshot(phonePage, inputs, { type: "none" })).toBe(
      first,
    );
    expect(parsedSnapshot(first).markdown).toContain("````json");
    expect(ReadResultSchema.safeParse(JSON.parse(first)).success).toBe(true);
  });
  test("omits a projected body that exceeds the complete-envelope budget", () => {
    const body = phoneBody();
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new Error("Expected fixture object");
    const facts = body.phone;
    if (!facts || typeof facts !== "object" || Array.isArray(facts))
      throw new Error("Expected phone facts");
    const raw = captureReadSnapshot(phonePage, phoneInputs, {
      type: "response",
      status: 200,
      media_type: "application/json",
      body: jsonBytes({
        ...body,
        phone: { ...facts, carrier: "é".repeat(10_000) },
      }),
    });
    const result = parsedSnapshot(raw);
    expect(result.markdown).toContain("omitted (body_too_large)");
    expect(result.markdown).toContain("12065550198");
    expect(utf8Bytes(raw)).toBeLessThanOrEqual(READ_RESULT_BYTES);
  });
  test("an oversized request fails instead of silently returning partial inputs", () => {
    const raw = captureReadSnapshot(
      phonePage,
      { path: { phone: "é".repeat(READ_RESULT_BYTES) }, query: {} },
      { type: "none" },
    );
    expect(JSON.parse(raw)).toMatchObject({
      outcome: "failed",
      reason: "snapshot_too_large",
    });
  });
  test("required envelope metadata also counts toward the result budget", () => {
    const raw = captureReadSnapshot(
      phonePage,
      { path: { phone: "a".repeat(16_050) }, query: {} },
      { type: "none" },
    );
    expect(JSON.parse(raw)).toMatchObject({
      outcome: "failed",
      reason: "snapshot_too_large",
    });
  });
  test("capture failures never expose exception details", () => {
    const path = Object.defineProperty({}, "phone", {
      get: () => {
        throw new Error("sensitive-exception");
      },
    });
    const raw = captureReadSnapshot(
      phonePage,
      { path, query: {} },
      { type: "none" },
    );
    expect(JSON.parse(raw)).toMatchObject({
      outcome: "failed",
      reason: "invalid_snapshot",
    });
    expect(raw).not.toContain("sensitive-exception");
    expect(
      ReadPageSchema.safeParse({ ...phonePage, doc_id: "\ud800" }).success,
    ).toBe(false);
  });
  test("bounds raw bodies before parsing and treats unsupported formats explicitly", () => {
    const oversized = parsedSnapshot(
      captureReadSnapshot(phonePage, phoneInputs, {
        type: "response",
        status: 200,
        media_type: "application/json",
        body: new ArrayBuffer(READ_BODY_BYTES + 1),
      }),
    );
    expect(oversized.omissions).toEqual(["body_too_large"]);
    const binary = parsedSnapshot(
      captureReadSnapshot(phonePage, phoneInputs, {
        type: "response",
        status: 200,
        media_type: "image/png",
        body: new ArrayBuffer(2),
      }),
    );
    expect(binary.omissions).toEqual(["unsupported_type"]);
    const invalid = parsedSnapshot(
      captureReadSnapshot(phonePage, phoneInputs, {
        type: "response",
        status: 200,
        media_type: "application/json",
        body: new Uint8Array([255]).buffer,
      }),
    );
    expect(invalid.omissions).toEqual(["invalid_json"]);
  });
  test("invalid or query-bearing page identity cannot become a snapshot", () => {
    expect(
      ReadPageSchema.safeParse({
        ...phonePage,
        expected_page_url: phonePage.expected_page_url + "?api_key=never",
      }).success,
    ).toBe(false);
    const result = JSON.parse(
      captureReadSnapshot({ ...phonePage, path: "/wrong" }, phoneInputs, {
        type: "none",
      }),
    );
    expect(result).toEqual({
      version: 1,
      outcome: "failed",
      page: null,
      reason: "invalid_snapshot",
    });
  });
});
