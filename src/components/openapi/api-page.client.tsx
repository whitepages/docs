"use client";
import { defineClientConfig } from "fumadocs-openapi/ui/client";
import { PrefillPanel } from "./prefill";

export default defineClientConfig({
  playground: { components: { CollapsiblePanel: PrefillPanel } },
});
