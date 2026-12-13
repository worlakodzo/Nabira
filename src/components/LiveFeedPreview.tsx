"use client";

// Phase 1 placeholder for the Live page: drives the lazy tick and shows the event
// feed and KPIs. Phase 2 replaces it with the canvas (docs/09-ui.md).

import { useEffect, useRef, useState } from "react";

interface LiveEvent {
  id: number;
  at: string;
  actor: string;
  kind: string;
  label: string;
  detail: string | null;
  level: "info" | "success" | "warning" | "error";
}

interface Summary {
  name: string;
  stats: Record<string, number>;
  counts: { items: number; below_reorder: number; active_runs: number; pending_approvals: number; purchase_orders: number };
}

const POLL_MS = 2500;

export function LiveFeedPreview({ worldId = "showcase" }: { worldId?: string }) {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cursor = useRef<number | null>(null);

  useEffect(() => {
    let stopped = false;
    async function loop() {
      try {
        await fetch(`/api/w/${worldId}/tick`, { method: "POST" });
        const q = cursor.current === null ? "limit=40" : `after=${cursor.current}&limit=200`;
        const [ev, sum] = await Promise.all([
          fetch(`/api/w/${worldId}/events?${q}`).then((r) => r.json()),
          fetch(`/api/w/${worldId}`).then((r) => r.json()),
        ]);
        if (stopped) return;
        if (ev.error) throw new Error(ev.error.message);
        cursor.current = ev.cursor;
        if (ev.events.length) setEvents((prev) => [...ev.events.slice().reverse(), ...prev].slice(0, 200));
        setSummary(sum);
        setError(null);
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
      if (!stopped) setTimeout(loop, POLL_MS);
    }
    loop();
    return () => {
      stopped = true;
    };
  }, [worldId]);

  const kpis = summary
    ? [
        ["Items monitored", summary.counts.items],
        ["Below reorder", summary.counts.below_reorder],
        ["Active runs", summary.counts.active_runs],
        ["Awaiting approval", summary.counts.pending_approvals],
        ["Purchase orders", summary.counts.purchase_orders],
        ["Negotiated savings", `GHS ${(summary.stats.savings ?? 0).toLocaleString()}`],
      ]
    : [];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex items-center gap-2">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-success" />
        </span>
        <h1 className="text-lg font-semibold">Nabira · Live</h1>
        <span className="text-sm text-muted">{summary?.name}</span>
      </div>
      <p className="mt-1 text-sm text-muted">Simulated sales drain stock; the agents restock it. Everything below is a persisted event.</p>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {kpis.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-surface p-3">
            <div className="text-xs text-muted">{label}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      {error && <div className="mt-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{error}</div>}

      <ol className="mt-5 divide-y divide-border rounded-lg border border-border bg-surface">
        {events.map((e) => (
          <li key={e.id} className="flex gap-3 px-4 py-2.5 text-sm">
            <span className="w-16 shrink-0 tabular-nums text-muted">{new Date(e.at).toLocaleTimeString([], { hour12: false })}</span>
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot(e.level)}`} />
            <div className="min-w-0">
              <div>
                <span className="font-medium">{actorLabel(e.actor)}</span> · {e.label}
              </div>
              {e.detail && <div className="mt-0.5 whitespace-pre-line text-xs text-muted">{e.detail}</div>}
            </div>
          </li>
        ))}
        {!events.length && <li className="px-4 py-6 text-center text-sm text-muted">Waiting for the first events…</li>}
      </ol>
    </div>
  );
}

function dot(level: LiveEvent["level"]) {
  return { info: "bg-border", success: "bg-success", warning: "bg-warning", error: "bg-danger" }[level];
}

function actorLabel(actor: string) {
  return (
    {
      simulator: "Consumption Simulator",
      inventory_agent: "Inventory Agent",
      procurement_agent: "Procurement Agent",
      workflow_engine: "Workflow Engine",
      policy: "Approval policy",
      human: "Person",
      supplier: "Supplier",
      erp: "ERP",
    } as Record<string, string>
  )[actor] ?? actor;
}
