import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { flattenOptionalUnions } from "./openapi-transform";
import {
  approvedReadOperation,
  readManifest,
  resolveReadSchema,
} from "./docs-assistant-read-manifest";
import {
  projectReadBody,
  sensitiveReadValue,
} from "./docs-assistant-read-projection";
import {
  jsonBytes,
  minimumReadValue,
  observedOperation,
  phoneBody,
  readOperation,
} from "./docs-assistant-read.test-helpers";

function approve(
  operation: unknown = observedOperation(),
  schemas: unknown = readManifest.schemas,
  path = readOperation().path,
  method = "get",
) {
  return approvedReadOperation(operation, schemas, path, method);
}

describe("reviewed operation compatibility", () => {
  test("accepts both reviewed operations and renderer-flattened optional types", () => {
    for (const operation of readManifest.operations) {
      const observed = observedOperation(operation.operation_id);
      expect(
        approvedReadOperation(
          observed,
          readManifest.schemas,
          operation.path,
          "get",
        ),
      ).toEqual(operation);
      expect(
        approvedReadOperation(
          flattenOptionalUnions(z.json().parse(observed)),
          flattenOptionalUnions(z.json().parse(readManifest.schemas)),
          operation.path,
          "get",
        ),
      ).toEqual(operation);
    }
  });
  test("wrong path/method, missing/new controls, malformed definitions and unreviewed operations fail closed", () => {
    expect(
      approve(observedOperation(), readManifest.schemas, "/other"),
    ).toBeNull();
    expect(
      approve(
        observedOperation(),
        readManifest.schemas,
        readOperation().path,
        "post",
      ),
    ).toBeNull();
    expect(approve({ ...observedOperation(), parameters: [] })).toBeNull();
    expect(
      approve({
        ...observedOperation(),
        parameters: [
          ...observedOperation().parameters,
          { name: "new_control", in: "query", schema: { type: "string" } },
        ],
      }),
    ).toBeNull();
    expect(approvedReadOperation({}, {}, "/", "get")).toBeNull();
    expect(
      approve({ ...observedOperation(), operationId: "unreviewed_operation" }),
    ).toBeNull();
  });
  test("a new response property does not expand disclosure or disable known paths", () => {
    const root = readManifest.schemas.PhoneLookupV2ResponseDto;
    const properties = root.properties;
    if (
      !properties ||
      typeof properties !== "object" ||
      Array.isArray(properties)
    )
      throw new Error("Expected schema properties");
    expect(
      approve(observedOperation(), {
        ...readManifest.schemas,
        PhoneLookupV2ResponseDto: {
          ...root,
          properties: { ...properties, debug: { type: "string" } },
        },
      }),
    ).not.toBeNull();
  });
  test("changed or newly sensitive approved response nodes disable the projection", () => {
    expect(
      approve(observedOperation(), {
        ...readManifest.schemas,
        PhoneFactsDto: { type: "string" },
      }),
    ).toBeNull();
    expect(
      approve(observedOperation(), {
        ...readManifest.schemas,
        PhoneFactsDto: {
          ...readManifest.schemas.PhoneFactsDto,
          writeOnly: true,
        },
      }),
    ).toBeNull();
    expect(
      approve(observedOperation(), {
        ...readManifest.schemas,
        PhoneFactsDto: { $ref: "https://untrusted.invalid/schema" },
      }),
    ).toBeNull();
  });
  test("schema resolution never fetches nonlocal or recursive references", () => {
    expect(
      resolveReadSchema({ $ref: "https://untrusted.invalid/schema" }, {}),
    ).toBeNull();
    expect(
      resolveReadSchema({ $ref: "#/components/schemas/Absent" }, {}),
    ).toBeNull();
    expect(
      resolveReadSchema(
        { $ref: "#/components/schemas/Loop" },
        { Loop: { $ref: "#/components/schemas/Loop" } },
      ),
    ).toBeNull();
  });
});

describe("positive response projection", () => {
  test("keeps approved fields, nulls and collections, but removes nested credential, URL and unknown fields", () => {
    const person = minimumReadValue({
      $ref: "#/components/schemas/PersonSearchResultDto",
    });
    if (!person || typeof person !== "object" || Array.isArray(person))
      throw new Error("Expected person fixture");
    const projection = projectReadBody(
      jsonBytes({
        results: [
          {
            ...person,
            age: null,
            name: "Synthetic Person",
            api_key: "hidden-credential",
            extra: "unknown-private",
            linkedin_url: "https://example.test/?secret=hidden-link",
          },
        ],
        metadata: {
          page: 1,
          page_size: 15,
          result_count: 1,
          authorization: "Bearer hidden-header",
        },
        secret: "hidden-root",
      }),
      readOperation("search_person_by_name_phone_or_address_v2").response,
    );
    expect(projection.status).toBe("ready");
    if (projection.status !== "ready")
      throw new Error("Expected successful projection");
    const serialized = JSON.stringify(projection.value);
    expect(serialized).toContain("Synthetic Person");
    expect(serialized).toContain('"phones":[]');
    expect(serialized).toContain('"age":null');
    expect(serialized).not.toContain("hidden-");
    expect(serialized).not.toContain("unknown-private");
    expect(projection.omissions).toContain("credential_field");
    expect(projection.omissions).toContain("url_field");
    expect(projection.omissions).toContain("unknown_field");
  });
  test("requires declared required fields and correct approved types", () => {
    expect(projectReadBody(jsonBytes({}), readOperation().response)).toEqual({
      status: "omitted",
      reason: "projection_mismatch",
    });
    const body = phoneBody();
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new Error("Expected object fixture");
    expect(
      projectReadBody(
        jsonBytes({ ...body, people: "wrong type" }),
        readOperation().response,
      ).status,
    ).toBe("omitted");
    expect(
      projectReadBody(jsonBytes(body), readOperation().response).status,
    ).toBe("ready");
  });
  test("omits recognizable secret markers even in approved text fields", () => {
    const body = phoneBody();
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new Error("Expected object fixture");
    const facts = body.phone;
    if (!facts || typeof facts !== "object" || Array.isArray(facts))
      throw new Error("Expected phone facts");
    const projected = projectReadBody(
      jsonBytes({
        ...body,
        phone: { ...facts, carrier: "Authorization: Bearer do-not-share" },
      }),
      readOperation().response,
    );
    expect(projected.status).toBe("ready");
    expect(JSON.stringify(projected)).not.toContain("do-not-share");
    expect(JSON.stringify(projected)).toContain("sensitive_marker");
  });
  test("malformed, deeply nested and excessively populated JSON is bounded", () => {
    expect(
      projectReadBody(
        new TextEncoder().encode("not-json").buffer,
        readOperation().response,
      ),
    ).toEqual({ status: "omitted", reason: "invalid_json" });
    const deep = Array.from({ length: 20 }).reduce<unknown>(
      (value) => ({ nested: value }),
      null,
    );
    expect(
      projectReadBody(jsonBytes(deep), readOperation().response).status,
    ).toBe("omitted");
    expect(
      projectReadBody(
        jsonBytes(Array.from({ length: 1_024 }, () => 0)),
        readOperation().response,
      ).status,
    ).toBe("omitted");
  });
  test.each([
    "api_key=sentinel",
    "API-Key: sentinel",
    "Bearer sentinel",
    "password: sentinel",
    "refresh_token=sentinel",
  ])("recognizes the credential marker %s", (value) => {
    expect(sensitiveReadValue(value)).toBe(true);
    expect(sensitiveReadValue("Synthetic Person")).toBe(false);
  });
});
