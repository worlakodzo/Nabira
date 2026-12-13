import type { Db } from "./db";

/** Canvas node ids. Keep in sync with docs/09-ui.md "Live canvas nodes". */
export const NODE = {
  simulator: "source:simulator",
  stock: "system:inventory",
  inventoryAgent: "agent:inventory",
  procurementAgent: "agent:procurement",
  approver: "human:approver",
  erp: "system:erp",
  supplier: (code: string) => `supplier:${code}`,
} as const;

export type Actor =
  | "simulator"
  | "inventory_agent"
  | "procurement_agent"
  | "workflow_engine"
  | "policy"
  | "human"
  | "supplier"
  | "erp";

export interface NewEvent {
  worldId: string;
  runId?: string | null;
  actor: Actor;
  kind: string;
  from?: string | null;
  to?: string | null;
  label: string;
  detail?: string | null;
  data?: Record<string, unknown>;
  level?: "info" | "success" | "warning" | "error";
}

export async function emit(db: Db, e: NewEvent): Promise<number> {
  const rows = await db.query<{ id: number }>(
    `insert into public.events (world_id, run_id, actor, kind, from_node, to_node, label, detail, data, level)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [
      e.worldId,
      e.runId ?? null,
      e.actor,
      e.kind,
      e.from ?? null,
      e.to ?? null,
      e.label,
      e.detail ?? null,
      JSON.stringify(e.data ?? {}),
      e.level ?? "info",
    ],
  );
  return rows.rows[0].id;
}

export interface EventRow {
  id: number;
  world_id: string;
  run_id: string | null;
  at: string;
  actor: Actor;
  kind: string;
  from_node: string | null;
  to_node: string | null;
  label: string;
  detail: string | null;
  data: Record<string, unknown>;
  level: string;
}
