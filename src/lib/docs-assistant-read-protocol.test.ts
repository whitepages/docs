import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import fixture from "./docs-assistant-read.fixture.json";
import { parseEvent } from "./docs-assistant";
import { captureReadSnapshot } from "./docs-assistant-read";
import {
  ReadAcknowledgmentSchema,
  ReadHandoffSchema,
  ReadSubmissionSchema,
  parseReadEvent,
} from "./docs-assistant-read-protocol";
import { phonePage } from "./docs-assistant-read.test-helpers";

function expectWire(actual: unknown, expected: unknown): void {
  expect(actual).toEqual(expected);
}

test("shared wire fixtures retain exact snapshot bytes and acknowledgment digest", () => {
  expectWire(ReadHandoffSchema.parse(fixture.handoff), fixture.handoff);
  expectWire(ReadSubmissionSchema.parse(fixture.stage), fixture.stage);
  expectWire(
    ReadSubmissionSchema.parse(fixture.continuation),
    fixture.continuation,
  );
  expectWire(
    ReadSubmissionSchema.parse(fixture.settlement),
    fixture.settlement,
  );
  expectWire(
    ReadAcknowledgmentSchema.parse(fixture.acknowledgment),
    fixture.acknowledgment,
  );
  const result = captureReadSnapshot(
    phonePage,
    { path: { phone: "12065550198" }, query: {} },
    { type: "none" },
  );
  expect(result).toBe(fixture.stage.results[0].result);
  expect(createHash("sha256").update(result).digest("hex")).toBe(
    fixture.acknowledgment.accepted[0].result_sha256,
  );
  expect(fixture.stage.request_id).not.toBe(fixture.handoff.request_id);
  expect(fixture.continuation.request_id).not.toBe(fixture.stage.request_id);
});

test("new handoff remains isolated from the old event parser", () => {
  expect(() => parseEvent(fixture.handoff)).toThrow();
  expectWire(parseReadEvent(fixture.handoff), fixture.handoff);
  const ordinary = {
    type: "assistant_text",
    content: "Documentation still works.",
  };
  expect(parseReadEvent(ordinary)).toEqual(parseEvent(ordinary));
});

test("handoffs reject unknown tools, model arguments, duplicate calls and stale URL components", () => {
  const call = fixture.handoff.calls[0];
  for (const calls of [
    [{ ...call, name: "run_query" }],
    [{ ...call, arguments: { script: "arbitrary" } }],
    [call, call],
    [
      {
        ...call,
        expected_page: {
          ...call.expected_page,
          expected_page_url:
            call.expected_page.expected_page_url + "?secret=never",
        },
      },
    ],
    [{ ...call, call_id: "é".repeat(129) }],
    [],
  ])
    expect(
      ReadHandoffSchema.safeParse({ ...fixture.handoff, calls }).success,
    ).toBe(false);
  expect(
    ReadHandoffSchema.safeParse({
      ...fixture.handoff,
      request_id: "00000000-0000-0000-0000-000000000000",
    }).success,
  ).toBe(false);
});

test("staging rejects duplicate IDs, arbitrary result envelopes and phase confusion", () => {
  const result = fixture.stage.results[0];
  for (const value of [
    { ...fixture.stage, results: [result, result] },
    { ...fixture.stage, results: [{ ...result, result: "invalid-json" }] },
    {
      ...fixture.stage,
      results: [
        {
          ...result,
          result: JSON.stringify({
            version: 1,
            outcome: "executed",
            api_key: "never",
          }),
        },
      ],
    },
    { ...fixture.stage, results: [{ ...result, result: "é".repeat(9000) }] },
    { ...fixture.continuation, results: [result] },
    { ...fixture.settlement, call_ids: ["read-call", "read-call"] },
    { ...fixture.settlement, call_ids: [] },
  ])
    expect(ReadSubmissionSchema.safeParse(value).success).toBe(false);
});

test("acknowledgments require bounded unique IDs and lowercase SHA-256", () => {
  const accepted = fixture.acknowledgment.accepted[0];
  expect(
    ReadAcknowledgmentSchema.safeParse({
      ...fixture.acknowledgment,
      accepted: [accepted, accepted],
    }).success,
  ).toBe(false);
  expect(
    ReadAcknowledgmentSchema.safeParse({
      ...fixture.acknowledgment,
      accepted: [{ ...accepted, result_sha256: "not-a-digest" }],
    }).success,
  ).toBe(false);
});
