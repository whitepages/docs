"use client";

import { useId, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Sparkles } from "lucide-react";
import {
  ChatbotInteraction,
  trackChatbotLink,
} from "@/lib/docs-assistant-analytics";
import { prefillPreview, type PrefilledLink } from "@/lib/docs-assistant-links";

export function ExampleChip({ link }: { readonly link: PrefilledLink }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const preview = prefillPreview(link.inputs);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="docs-assistant-example-chip"
          title={`Prefilled example\n${preview}\nNo query runs automatically.`}
          aria-describedby={open ? id : undefined}
          onClick={(event) =>
            trackChatbotLink(
              ChatbotInteraction.FollowPrefilledLink,
              event.button,
            )
          }
          onAuxClick={(event) =>
            trackChatbotLink(
              ChatbotInteraction.FollowPrefilledLink,
              event.button,
            )
          }
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          className="not-prose inline-flex items-center gap-1 rounded-full border border-fd-primary/25 bg-fd-primary/10 px-2 py-0.5 align-baseline text-xs font-medium text-fd-primary no-underline hover:bg-fd-primary/20 focus-visible:outline-2 focus-visible:outline-fd-ring"
        >
          <Sparkles className="size-3" aria-hidden="true" />
          {link.label}
        </a>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          id={id}
          role="tooltip"
          side="top"
          align="start"
          sideOffset={6}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="pointer-events-none z-[60] max-w-72 rounded-lg border bg-fd-popover p-3 text-sm text-fd-popover-foreground shadow-lg"
        >
          <p className="font-medium">Prefilled example</p>
          <p className="mt-1 text-xs text-fd-muted-foreground">{link.title}</p>
          <pre className="my-2 whitespace-pre-wrap break-words text-xs">
            {preview}
          </pre>
          <p className="text-xs text-fd-muted-foreground">
            Opens the example without running a query.
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
