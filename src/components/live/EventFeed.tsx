"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import type { LiveEvent } from "@/lib/api";
import { ACTOR_LABEL, clock } from "@/lib/format";

const ACTOR_DOT: Record<string, string> = {
  simulator: "bg-muted",
  inventory_agent: "bg-info",
  procurement_agent: "bg-accent",
  workflow_engine: "bg-text",
  policy: "bg-warning",
  human: "bg-warning",
  supplier: "bg-success",
  erp: "bg-info",
};

export function EventFeed({ events, focusRunId, className }: { events: LiveEvent[]; focusRunId?: string | null; className?: string }) {
  const [onlyRun, setOnlyRun] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const list = onlyRun && focusRunId ? events.filter((e) => e.run_id === focusRunId) : events;

  return (
    <section className={cn("flex min-h-0 flex-col rounded-lg border border-border bg-surface", className)}>
      <header className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted">What&apos;s happening</h2>
        <div className="flex rounded-md border border-border p-0.5 text-[11px]">
          <button className={cn("rounded px-2 py-0.5", !onlyRun && "bg-hover font-medium")} onClick={() => setOnlyRun(false)}>
            All
          </button>
          <button className={cn("rounded px-2 py-0.5 disabled:opacity-40", onlyRun && "bg-hover font-medium")} onClick={() => setOnlyRun(true)} disabled={!focusRunId}>
            This run
          </button>
        </div>
      </header>
      <ol className="min-h-0 flex-1 overflow-y-auto">
        {list.map((e) => (
          <li key={e.id} className="border-b border-border/60 last:border-0">
            <button className="flex w-full gap-2.5 px-3 py-2 text-left hover:bg-hover" onClick={() => setOpen(open === e.id ? null : e.id)}>
              <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", e.level === "error" ? "bg-danger" : e.level === "warning" ? "bg-warning" : ACTOR_DOT[e.actor] ?? "bg-muted")} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2 text-[11px] text-muted">
                  <span className="font-medium text-text">{ACTOR_LABEL[e.actor] ?? e.actor}</span>
                  <span className="ml-auto tabular-nums">{clock(e.at)}</span>
                </span>
                <span className={cn("block text-[13px] leading-snug", e.level === "success" && "text-success", e.level === "error" && "text-danger")}>{e.label}</span>
                {e.detail && (
                  <span className={cn("mt-0.5 block whitespace-pre-line text-xs text-muted", open !== e.id && "line-clamp-2")}>{e.detail}</span>
                )}
              </span>
              {e.detail && e.detail.length > 90 && <ChevronDown className={cn("mt-1 h-3 w-3 shrink-0 text-muted transition-transform", open === e.id && "rotate-180")} />}
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="px-3 py-10 text-center text-sm text-muted">Waiting for the first events…</li>}
      </ol>
    </section>
  );
}
