"use client";

import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Custom,
  DefaultCollapsiblePanel,
  type CollapsiblePanelProps,
} from "fumadocs-openapi/playground/client";
import {
  planPrefill,
  type PrefillField,
  type PrefillParameter,
  type PrefillPlan,
} from "@/lib/docs-assistant-prefill";

const PrefillContext = createContext<PrefillPlan>({ status: "absent" });

function subscribeLocation(notify: () => void): () => void {
  window.addEventListener("popstate", notify);
  return () => window.removeEventListener("popstate", notify);
}
function currentLocation(): string {
  return window.location.href;
}
function serverLocation(): string {
  return "";
}

export function PrefillProvider({
  parameters,
  children,
}: {
  readonly parameters: readonly PrefillParameter[];
  readonly children: ReactNode;
}) {
  const location = useSyncExternalStore(
    subscribeLocation,
    currentLocation,
    serverLocation,
  );
  const plan = useMemo(
    () => planPrefill(location, parameters),
    [location, parameters],
  );
  return (
    <PrefillContext value={plan}>
      {plan.status === "invalid" && (
        <p
          role="status"
          className="not-prose rounded-lg border p-3 text-sm text-fd-muted-foreground"
        >
          This example link has unsupported inputs. Nothing was applied.
        </p>
      )}
      {children}
    </PrefillContext>
  );
}

function PrefillBinding({ field }: { readonly field: PrefillField }) {
  const { setValue } = Custom.useController([field.location, field.name]);
  const apply = useEffectEvent(() => setValue(structuredClone(field.value)));
  useEffect(() => {
    let active = true;
    // Fumadocs resets its example defaults in the parent's passive effect.
    queueMicrotask(() => {
      if (active) apply();
    });
    return () => {
      active = false;
    };
  }, [field.value]);
  return null;
}

export function PrefillPanel(props: CollapsiblePanelProps) {
  const plan = useContext(PrefillContext);
  const location = props["data-type"];
  const fields =
    plan.status === "ready"
      ? plan.fields.filter((field) => field.location === location)
      : [];
  return (
    <>
      {fields.map((field) => (
        <PrefillBinding key={`${field.location}:${field.name}`} field={field} />
      ))}
      <DefaultCollapsiblePanel
        key={fields.length > 0 ? "prefilled" : "standard"}
        {...props}
        defaultOpen={fields.length > 0 || props.defaultOpen}
      />
    </>
  );
}
