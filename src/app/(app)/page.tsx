"use client";

import Link from "next/link";
import { useState } from "react";
import { Pause, Play, ShoppingBag, StepForward } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorld } from "@/components/world";
import { useItems, useNow, useRun, useRuns, useSummary, useSuppliers, useWorldAction } from "@/lib/hooks";
import { duration, money, qty, stateLabel } from "@/lib/format";
import { Button, ErrorBanner, Select, Skeleton, Stat, StatusIcon, runStatusOf } from "@/components/ui";
import { LiveCanvas } from "@/components/live/LiveCanvas";
import { EventFeed } from "@/components/live/EventFeed";
import { useLiveFeed } from "@/components/live/useLiveFeed";
import { HowItWorks } from "@/components/live/HowItWorks";

export default function LivePage() {
  const { worldId } = useWorld();
  // remount per world so the feed, pins and pulses start clean
  return <LiveView key={worldId} />;
}

function LiveView() {
  const world = useWorld();
  const { data: summary } = useSummary();
  const { data: suppliers = [] } = useSuppliers();
  const { data: runs = [] } = useRuns({ limit: 8 });
  const { events, pulses, error } = useLiveFeed(world.worldId, world.ready);
  const [pinnedRun, setPinnedRun] = useState<string | null>(null);
  const now = useNow(1000);

  // Follow the newest active run unless one is pinned.
  const followRun = runs.find((r) => r.status === "active") ?? runs[0];
  const focusId = pinnedRun && runs.some((r) => r.id === pinnedRun) ? pinnedRun : followRun?.id;
  const { data: run } = useRun(focusId);

  const s = summary?.stats ?? {};
  const c = summary?.counts;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Live</h1>
          <p className="mt-0.5 text-sm text-muted">
            {world.isSandbox
              ? "Your sandbox. You approve purchases and confirm deliveries."
              : "The demo shop, running on its own: simulated sales drain stock, the agents restock it."}
          </p>
        </div>
        {world.isSandbox && <SandboxControls />}
      </div>

      <HowItWorks />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {summary ? (
          <>
            <Stat label="Items" value={c!.items} />
            <Stat label="At reorder point" value={c!.below_reorder} />
            <Stat label="Active runs" value={c!.active_runs} />
            <Stat label="Awaiting approval" value={<Link href="/purchasing" className={cn(c!.pending_approvals > 0 && "text-warning")}>{c!.pending_approvals}</Link>} />
            <Stat label="Orders placed" value={c!.purchase_orders} />
            <Stat label="Saved by negotiating" value={money(s.savings ?? 0)} />
            <Stat label="Lost sales" value={qty(s.lost_sales ?? 0)} />
          </>
        ) : (
          Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-[66px]" />)
        )}
      </div>

      <RunStrip runs={runs} focusId={focusId} pinned={!!pinnedRun} onPick={(id) => setPinnedRun(id === pinnedRun ? null : id)} now={now} />

      {error && <ErrorBanner error={new Error(error)} />}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="h-[440px] overflow-hidden rounded-lg border border-border bg-surface-muted md:h-[520px]">
          {summary ? <LiveCanvas summary={summary} suppliers={suppliers} run={run} pulses={pulses} now={now} /> : <Skeleton className="h-full w-full rounded-none" />}
        </div>
        <EventFeed events={events} focusRunId={focusId} className="h-[420px] xl:h-[520px]" />
      </div>

      {run && (
        <p className="text-xs text-muted">
          Showing run #{run.run_number} ({run.item.name}).{" "}
          <Link href={`/purchasing/runs/${run.id}`} className="text-accent hover:underline">
            Open the full run →
          </Link>
        </p>
      )}
    </div>
  );
}

function RunStrip({ runs, focusId, pinned, onPick, now }: { runs: ReturnType<typeof useRuns>["data"] & object; focusId?: string; pinned: boolean; onPick: (id: string) => void; now: number }) {
  if (!runs.length) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted">
        No replenishment runs yet. A run starts when an item reaches its reorder point.
      </div>
    );
  }
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {runs.map((r) => {
        const end = r.completed_at ? new Date(r.completed_at).getTime() : now;
        return (
          <button
            key={r.id}
            onClick={() => onPick(r.id)}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-lg border bg-surface px-3 py-2 text-left transition-colors hover:bg-hover",
              r.id === focusId ? "border-accent" : "border-border",
            )}
            title={r.id === focusId && pinned ? "Pinned — click again to follow live" : "Show on the canvas"}
          >
            <StatusIcon status={runStatusOf(r.state, r.status)} />
            <span className="text-sm">
              <span className="font-medium">
                #{r.run_number} {r.item_name.split(",")[0]}
              </span>
              <span className="block text-[11px] text-muted">
                {stateLabel(r.state)} · {duration(end - new Date(r.started_at).getTime())}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SandboxControls() {
  const { data: summary } = useSummary();
  const { data: items = [] } = useItems();
  const [itemId, setItemId] = useState("");
  const sim = useWorldAction<{ action: string; item_id?: string }>("POST", "/simulator");
  const running = summary?.sim_running;
  const selected = itemId || items[0]?.id || "";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant={running ? "secondary" : "primary"} size="sm" loading={sim.isPending && sim.variables?.action !== "consume_once"} onClick={() => sim.mutate({ action: running ? "pause" : "start" })}>
        {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        {running ? "Pause demand" : "Start demand"}
      </Button>
      <div className="flex items-center gap-1">
        <Select value={selected} onChange={(e) => setItemId(e.target.value)} className="h-7 w-44 text-xs" aria-label="Item to sell">
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name.split(",")[0]} ({qty(i.available_qty)})
            </option>
          ))}
        </Select>
        <Button size="sm" disabled={!selected} onClick={() => sim.mutate({ action: "consume_once", item_id: selected })}>
          <ShoppingBag className="h-3.5 w-3.5" /> Sell once
        </Button>
      </div>
      <Button size="sm" variant="ghost" onClick={() => sim.mutate({ action: "step" })} title="Advance waiting workflow steps now">
        <StepForward className="h-3.5 w-3.5" /> Step
      </Button>
      {sim.error && <span className="text-xs text-danger">{(sim.error as Error).message}</span>}
    </div>
  );
}
