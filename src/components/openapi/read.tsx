"use client";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import {
  Custom,
  DefaultResultDisplay,
  type CollapsiblePanelProps,
  type ResultDisplayProps,
} from "fumadocs-openapi/playground/client";
import { PrefillPanel } from "./prefill";
import {
  captureReadSnapshot,
  type DisplayedReadResult,
  type ReadValues,
} from "@/lib/docs-assistant-read";
import { type ReadManifestOperation } from "@/lib/docs-assistant-read-manifest";
import { serializeReadResult } from "@/lib/docs-assistant-read-contract";
import {
  readPageIdentity,
  registerReadPage,
} from "@/lib/docs-assistant-read-page";

interface Binding {
  readonly operation: ReadManifestOperation;
  readonly values: { current: ReadValues };
  readonly result: {
    current: {
      readonly owner: symbol;
      readonly displayed: DisplayedReadResult;
    } | null;
  };
}
const BindingContext = createContext<Binding | null>(null);
export function ReadPageProvider({
  operation,
  children,
}: {
  readonly operation: ReadManifestOperation;
  readonly children: ReactNode;
}) {
  const values = useRef<ReadValues>({ path: {}, query: {} });
  const result = useRef<Binding["result"]["current"]>(null);
  useLayoutEffect(() => {
    const mountedPage = window.location.origin + window.location.pathname;
    return registerReadPage((page) =>
      page.expected_page_url !== mountedPage
        ? serializeReadResult({
            version: 1,
            outcome: "unsupported",
            page: null,
            reason: "unsupported_page",
          })
        : captureReadSnapshot(
            readPageIdentity(page, operation.operation_id),
            values.current,
            result.current?.displayed ?? { type: "none" },
          ),
    );
  }, [operation]);
  return (
    <BindingContext value={{ operation, values, result }}>
      {children}
    </BindingContext>
  );
}
function ReadField({
  location,
  name,
}: {
  readonly location: "path" | "query";
  readonly name: string;
}) {
  const binding = useContext(BindingContext);
  const { value } = Custom.useController([location, name]);
  useLayoutEffect(() => {
    if (binding)
      binding.values.current = {
        ...binding.values.current,
        [location]: { ...binding.values.current[location], [name]: value },
      };
  }, [binding, location, name, value]);
  return null;
}
export function ReadPanel(props: CollapsiblePanelProps) {
  const binding = useContext(BindingContext);
  return (
    <>
      {binding?.operation.parameters
        .filter((field) => field.in === props["data-type"])
        .map((field) => (
          <ReadField
            key={`${field.in}:${field.name}`}
            location={field.in}
            name={field.name}
          />
        ))}
      <PrefillPanel {...props} />
    </>
  );
}
export function ReadResultDisplay(props: ResultDisplayProps) {
  const binding = useContext(BindingContext);
  useLayoutEffect(() => {
    if (!binding) return;
    const owner = Symbol("Read result");
    const displayed: DisplayedReadResult =
      props.data.type === "client_error"
        ? { type: "client_error" }
        : {
            type: "response",
            status: props.data.status,
            body: props.data.body,
            media_type: props.data.headers.get("Content-Type") ?? "",
          };
    binding.result.current = { owner, displayed };
    return () => {
      if (binding.result.current?.owner === owner)
        binding.result.current = null;
    };
  }, [binding, props.data]);
  return <DefaultResultDisplay {...props} />;
}
