import { expect, test } from "bun:test";
import { readCurrentPage, registerReadPage } from "./docs-assistant-read-page";
import { phonePage } from "./docs-assistant-read.test-helpers";

test("registration never captures and ambiguous adapters fail closed", () => {
  let captures = 0;
  const first = registerReadPage(() => {
    captures++;
    return "first";
  });
  const second = registerReadPage(() => {
    captures++;
    return "second";
  });
  try {
    expect(captures).toBe(0);
    expect(JSON.parse(readCurrentPage(phonePage)).outcome).toBe("unsupported");
    expect(captures).toBe(0);
    first();
    expect(readCurrentPage(phonePage)).toBe("second");
    expect(captures).toBe(1);
    first();
    expect(readCurrentPage(phonePage)).toBe("second");
  } finally {
    first();
    second();
  }
  expect(JSON.parse(readCurrentPage(phonePage)).outcome).toBe("unsupported");
});
