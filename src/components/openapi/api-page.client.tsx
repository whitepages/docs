"use client";
import { defineClientConfig } from "fumadocs-openapi/ui/client";
import { ReadPanel, ReadResultDisplay } from "./read";

export default defineClientConfig({
  playground: {
    components: {
      CollapsiblePanel: ReadPanel,
      ResultDisplay: ReadResultDisplay,
    },
  },
});
