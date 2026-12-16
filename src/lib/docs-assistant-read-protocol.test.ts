import { expect, test } from "bun:test";
import { parseEvent } from "./docs-assistant";
import { readParsedEvents } from "./docs-assistant-stream";
import fixture from "./docs-assistant-read.fixture.json";
import {
  ReadAdvertisementsSchema,
  ReadHandoffSchema,
  ReadSubmissionSchema,
  ReadAcknowledgmentSchema,
  ReadIssuedAcknowledgmentSchema,
  parseReadEvent,
  READ_TOOL_NAME,
  READ_PROTOCOL_SCOPE,
  readDeliveryId,
} from "./docs-assistant-read-protocol";

const equal = (actual: unknown, expected: unknown) =>
  expect(actual).toEqual(expected);
test("async V1 shares exact snapshot bytes and acknowledgment digest", async () => {
  expect(READ_PROTOCOL_SCOPE).toBe("api-docs-assistant");
  equal(ReadHandoffSchema.parse(fixture.operation), fixture.operation);
  const delivery = ReadSubmissionSchema.parse(fixture.delivery);
  expect(
    await readDeliveryId(delivery.cursor, delivery.results[0].call_id),
  ).toBe(delivery.request_id);
  equal(delivery, fixture.delivery);
  equal(
    ReadAcknowledgmentSchema.parse(fixture.acknowledgment),
    fixture.acknowledgment,
  );
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(delivery.results[0].result),
  );
  expect(
    Array.from(new Uint8Array(bytes), (value) =>
      value.toString(16).padStart(2, "0"),
    ).join(""),
  ).toBe(fixture.acknowledgment.accepted[0].result_sha256);
});
test("only explicitly capable parsers accept browser operations; operations are not terminal", async () => {
  expect(() => parseEvent(fixture.operation)).toThrow();
  const completed = {
    type: "completed",
    conversation_id: fixture.operation.conversation_id,
    request_id: fixture.operation.request_id,
  };
  const events: unknown[] = [];
  await readParsedEvents(
    new Response(
      [
        fixture.operation,
        { type: "assistant_text", content: "I can continue while you decide." },
        completed,
      ]
        .map((value) => `data: ${JSON.stringify(value)}\n\n`)
        .join(""),
    ),
    (event) => events.push(event),
    parseReadEvent,
    (event) => event.type === "completed" || event.type === "failed",
  );
  expect(events).toHaveLength(3);
  equal(parseReadEvent(completed), parseEvent(completed));
});
test("approval negotiation is closed to Read and does not invent rejection or execution", () => {
  for (const approval of ["reject", "ask", "auto_accept"]) {
    expect(
      ReadAdvertisementsSchema.parse([{ name: READ_TOOL_NAME, approval }]),
    ).toHaveLength(1);
  }
  expect(
    ReadAdvertisementsSchema.safeParse([
      { name: "run_query", approval: "auto_accept" },
    ]).success,
  ).toBe(false);
  expect(
    ReadAdvertisementsSchema.safeParse([
      { name: READ_TOOL_NAME, approval: "once" },
    ]).success,
  ).toBe(false);
  expect(
    ReadHandoffSchema.safeParse({
      ...fixture.operation,
      calls: [{ ...fixture.operation.calls[0], approval: "reject" }],
    }).success,
  ).toBe(false);
  for (const approval of ["ask", "auto_accept"]) {
    const operation = {
      ...fixture.operation,
      calls: [{ ...fixture.operation.calls[0], approval }],
    };
    const ack = {
      type: "browser_operation_issued",
      operation,
      call_id: "read-call",
      status: approval === "ask" ? "approval_requested" : "execution_issued",
      message: "Requested, not executed. Results may arrive later.",
    };
    expect(ReadIssuedAcknowledgmentSchema.safeParse(ack).success).toBe(true);
    expect(
      ReadIssuedAcknowledgmentSchema.safeParse({ ...ack, status: "executed" })
        .success,
    ).toBe(false);
    expect(
      ReadIssuedAcknowledgmentSchema.safeParse({ ...ack, call_id: "another" })
        .success,
    ).toBe(false);
  }
});
test("later results are a distinct input, not stage/continue or replacement tool responses", () => {
  expect(
    ReadSubmissionSchema.safeParse({ ...fixture.delivery, phase: "stage" })
      .success,
  ).toBe(false);
  expect(
    ReadSubmissionSchema.safeParse({
      ...fixture.delivery,
      results: [fixture.delivery.results[0], fixture.delivery.results[0]],
    }).success,
  ).toBe(false);
  expect(
    ReadHandoffSchema.safeParse({
      ...fixture.operation,
      calls: [
        { ...fixture.operation.calls[0], arguments: { script: "execute" } },
      ],
    }).success,
  ).toBe(false);
  expect(
    ReadSubmissionSchema.safeParse({
      ...fixture.delivery,
      request_id: "00000000-0000-0000-0000-000000000000",
    }).success,
  ).toBe(false);
  expect(
    ReadSubmissionSchema.safeParse({
      ...fixture.delivery,
      results: [{ call_id: "read-call", result: "secret" }],
    }).success,
  ).toBe(false);
  expect(
    ReadSubmissionSchema.safeParse({
      ...fixture.delivery,
      results: [
        {
          call_id: "read-call",
          result: JSON.stringify({
            version: 1,
            outcome: "executed",
            page: fixture.delivery.actual_page,
            markdown: "x".repeat(16385),
            omissions: [],
          }),
        },
      ],
    }).success,
  ).toBe(false);
});
