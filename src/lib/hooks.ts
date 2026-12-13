"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorld } from "@/components/world";
import {
  api,
  w,
  type AgentDetail,
  type AgentWithStats,
  type Item,
  type ItemDetail,
  type LiveEvent,
  type PurchaseOrder,
  type RunDetail,
  type RunListItem,
  type Supplier,
  type WorldSummary,
} from "./api";

const FAST = 2500;
const NORMAL = 4000;

export function useSummary() {
  const { worldId, ready } = useWorld();
  return useQuery({ queryKey: ["world", worldId, "summary"], queryFn: () => api<WorldSummary>(w(worldId)), enabled: ready, refetchInterval: FAST });
}

export function useItems() {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "items"],
    queryFn: () => api<{ items: Item[] }>(w(worldId, "/items")).then((r) => r.items),
    enabled: ready,
    refetchInterval: NORMAL,
  });
}

export function useItem(itemId: string | null) {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "item", itemId],
    queryFn: () => api<ItemDetail>(w(worldId, `/items/${itemId}`)),
    enabled: ready && !!itemId,
    refetchInterval: NORMAL,
  });
}

export function useRuns(opts: { status?: string; limit?: number } = {}) {
  const { worldId, ready } = useWorld();
  const qs = new URLSearchParams({ limit: String(opts.limit ?? 50), ...(opts.status ? { status: opts.status } : {}) });
  return useQuery({
    queryKey: ["world", worldId, "runs", opts.status ?? "all", opts.limit ?? 50],
    queryFn: () => api<{ runs: RunListItem[] }>(w(worldId, `/runs?${qs}`)).then((r) => r.runs),
    enabled: ready,
    refetchInterval: FAST,
  });
}

export function useRun(runId: string | null | undefined) {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "run", runId],
    queryFn: () => api<RunDetail>(w(worldId, `/runs/${runId}`)),
    enabled: ready && !!runId,
    refetchInterval: FAST,
  });
}

export function useSuppliers() {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "suppliers"],
    queryFn: () => api<{ suppliers: Supplier[] }>(w(worldId, "/suppliers")).then((r) => r.suppliers),
    enabled: ready,
    refetchInterval: 10000,
  });
}

export function usePurchaseOrders() {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "pos"],
    queryFn: () => api<{ purchase_orders: PurchaseOrder[] }>(w(worldId, "/purchase-orders")).then((r) => r.purchase_orders),
    enabled: ready,
    refetchInterval: NORMAL,
  });
}

export interface IntegrationStatus {
  provider: "internal" | "zoho_inventory" | "csv";
  status: "connected" | "disconnected" | "error" | "syncing";
  items: number;
  configured?: boolean;
  org_name?: string | null;
  file?: string | null;
  last_synced_at?: string | null;
  last_sync_result?: Record<string, number> | null;
  last_error?: string | null;
}

export function useIntegrations() {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "integrations"],
    queryFn: () => api<{ active_source: string; integrations: IntegrationStatus[] }>(w(worldId, "/integrations")),
    enabled: ready,
    refetchInterval: 10000,
  });
}

export function useAgents() {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "agents"],
    queryFn: () => api<{ agents: AgentWithStats[] }>(w(worldId, "/agents")).then((r) => r.agents),
    enabled: ready,
    refetchInterval: 8000,
  });
}

export function useAgent(agentId: string) {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "agent", agentId],
    queryFn: () => api<AgentDetail>(w(worldId, `/agents/${agentId}`)),
    enabled: ready,
    refetchInterval: 8000,
  });
}

export function useAgentActivity(actor: string) {
  const { worldId, ready } = useWorld();
  return useQuery({
    queryKey: ["world", worldId, "activity", actor],
    queryFn: () => api<{ events: LiveEvent[] }>(w(worldId, `/events?actor=${actor}&limit=60`)).then((r) => r.events.slice().reverse()),
    enabled: ready,
    refetchInterval: FAST,
  });
}

/** POST/PATCH/DELETE against the current world, refreshing every world query on success. */
export function useWorldAction<TBody = unknown, TResult = unknown>(method: "POST" | "PATCH" | "DELETE", path: string | ((vars: TBody) => string)) {
  const { worldId } = useWorld();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: TBody) =>
      api<TResult>(w(worldId, typeof path === "function" ? path(vars) : path), {
        method,
        body: method === "DELETE" ? undefined : ((vars as { body?: unknown })?.body ?? vars ?? {}),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["world", worldId] }),
  });
}

/**
 * The lazy clock (docs/02-architecture.md). While this page is visible, ask the
 * server to advance the world; it ticks at most once per interval however many
 * tabs call it.
 */
export function useTicker(intervalMs = 2500) {
  const { worldId, ready } = useWorld();
  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (document.visibilityState === "visible") {
        await fetch(w(worldId, "/tick"), { method: "POST" }).catch(() => {});
      }
      if (!stopped) timer = setTimeout(loop, intervalMs);
    };
    loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [worldId, ready, intervalMs]);
}

/** A clock that re-renders every `intervalMs`, for live durations. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
