"use client";
import { useEffect, useState, type ReactNode } from "react";
import { ReadChat } from "./read-chat";
import {
  readSelection,
  saveReadSelection,
} from "@/lib/docs-assistant-read-client";

export function CombinedReadRoot({
  gateway,
  legacy,
}: {
  readonly gateway: string;
  readonly legacy: (start: () => void) => ReactNode;
}) {
  const [mode, setMode] = useState<1 | 2 | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    try {
      setMode(readSelection(gateway).protocol);
    } catch {
      setError(true);
    }
  }, [gateway]);
  async function start() {
    try {
      await saveReadSelection(gateway, null, null);
      setMode(2);
    } catch {
      setError(true);
    }
  }
  if (error)
    return (
      <p
        role="status"
        className="fixed bottom-5 right-5 z-50 rounded border bg-fd-background p-3"
      >
        Saved chat state is unavailable. Documentation still works.
      </p>
    );
  return mode === 1 ? (
    legacy(() => void start())
  ) : mode === 2 ? (
    <ReadChat gateway={gateway} />
  ) : null;
}
