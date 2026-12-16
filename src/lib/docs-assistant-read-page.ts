import {
  ReadLocationSchema,
  serializeReadResult,
  type ReadPage,
} from "./docs-assistant-read-contract";

export type ReadLocation = ReturnType<typeof ReadLocationSchema.parse>;
type Capability = { readonly read: (page: ReadLocation) => string };
let registered: ReadonlyMap<symbol, Capability> = new Map();
export function registerReadPage(read: Capability["read"]): () => void {
  const owner = Symbol("Read page");
  registered = new Map([...registered, [owner, { read }]]);
  return () => {
    registered = new Map([...registered].filter(([id]) => id !== owner));
  };
}
export function readPageAvailable(): boolean {
  return registered.size === 1;
}
export function readCurrentPage(page: ReadLocation): string {
  const values = [...registered.values()];
  if (values.length !== 1)
    return serializeReadResult({
      version: 1,
      outcome: "unsupported",
      page: null,
      reason: "unsupported_page",
    });
  return values[0].read(page);
}
export function readPageIdentity(
  page: ReadLocation,
  operation: ReadPage["operation_id"],
): ReadPage {
  return { ...page, operation_id: operation };
}
