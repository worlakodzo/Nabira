"use client";

import "@xyflow/react/dist/style.css";
import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Background, BackgroundVariant, Controls, ReactFlow, type Edge, type Node, type NodeChange } from "@xyflow/react";
import type { RunDetail, Supplier, WorldSummary } from "@/lib/api";
import { money } from "@/lib/format";
import type { NodeStatus } from "@/components/ui";
import { LANES, POS, edgeSpecs, erpPosition, nodeViews, pipelineFor, stockSummary, supplierRows, type Pulse } from "./graph";
import { LaneNode, MatrixNode, PulseEdge, WorkerNode, type WorkerData } from "./nodes";

const nodeTypes = { worker: WorkerNode, matrix: MatrixNode, lane: LaneNode };
const edgeTypes = { pulse: PulseEdge };

const LINKS: Record<string, string> = {
  "source:simulator": "/agents/simulator",
  "system:inventory": "/inventory",
  "agent:inventory": "/agents/inventory",
  "agent:procurement": "/agents/procurement",
  suppliers: "/suppliers",
  "human:approver": "/purchasing",
  "system:erp": "/purchasing?tab=orders",
};

export function LiveCanvas({
  summary,
  suppliers,
  run,
  pulses,
  now,
}: {
  summary: WorldSummary | undefined;
  suppliers: Supplier[];
  run: RunDetail | null | undefined;
  pulses: Pulse[];
  now: number;
}) {
  const router = useRouter();
  // Nodes are rebuilt every render from live data; React Flow only shows a node once
  // it knows its size, so keep the measured sizes and hand them back each time.
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const onNodesChange = useCallback((changes: Iterable<NodeChange>) => {
    const dims = [...changes].filter((c) => c.type === "dimensions" && c.dimensions);
    if (!dims.length) return;
    setMeasured((prev) => {
      const next = { ...prev };
      for (const c of dims) if (c.type === "dimensions" && c.dimensions) next[c.id] = c.dimensions;
      return next;
    });
  }, []);
  const views = nodeViews(run, now);
  const activeEdges = new Map(pulses.map((p) => [p.edgeId, p]));
  const rows = supplierRows(suppliers, run);
  const codes = suppliers.map((s) => s.code);
  const activeNodes = new Set<string>();
  for (const p of pulses) {
    const spec = edgeSpecs(codes).find((e) => e.id === p.edgeId);
    if (spec) activeNodes.add(p.reverse ? spec.source : spec.target);
  }
  const activeCodes = pulses.filter((p) => p.edgeId.startsWith("proc-sup:")).map((p) => p.edgeId.slice(9));

  const v = (id: string, fallback: NodeStatus = "idle") => views[id] ?? { status: fallback };
  const settings = summary?.settings;
  const winner = run?.recommendation?.winner;
  const po = run?.purchase_order;

  const worker = (id: string, position: { x: number; y: number }, data: Omit<WorkerData, "active">): Node => ({
    id,
    type: "worker",
    position,
    data: { ...data, active: activeNodes.has(id) },
  });

  const raw: Node[] = [
    ...LANES.map((l) => ({ id: l.id, type: "lane", position: { x: l.x, y: -44 }, data: { label: l.label }, selectable: false })),
    worker("source:simulator", POS.simulator, {
      title: "Consumption Simulator",
      tag: "Deterministic",
      subtitle: summary?.sim_running ? `a sale every ${(summary.tick_interval_ms / 1000).toFixed(0)}s` : "paused",
      icon: "simulator",
      status: summary?.sim_running ? "running" : "idle",
      handles: ["b"],
    }),
    worker("system:inventory", POS.stock, {
      title: settings?.inventorySource === "zoho_inventory" ? "Zoho Inventory" : "Nabira inventory",
      tag: "Stock",
      subtitle: stockSummary(summary),
      icon: "stock",
      status: v("system:inventory").status === "idle" || v("system:inventory").status === "queued" ? "done" : v("system:inventory").status,
      meta: v("system:inventory").meta,
      handles: ["t", "out", "bin"],
    }),
    worker("agent:inventory", POS.inventory, {
      title: "Inventory Agent",
      tag: "AI agent",
      subtitle: run ? `${run.item.sku} · buy ${run.request.recommended_purchase_quantity}` : "watching stock",
      icon: "inventory",
      status: v("agent:inventory").status,
      meta: v("agent:inventory").meta,
      handles: ["in", "out"],
    }),
    worker("agent:procurement", POS.procurement, {
      title: "Procurement Agent",
      tag: "AI agent",
      subtitle: winner ? `GHS ${Math.round(winner.totalPrice).toLocaleString("en-GH")}` : run ? "sourcing" : "waiting",
      icon: "procurement",
      status: v("agent:procurement").status,
      meta: v("agent:procurement").meta,
      progress: pipelineFor(run),
      handles: ["in", "out", "b"],
    }),
    {
      id: "suppliers",
      type: "matrix",
      position: POS.suppliers,
      data: {
        rows,
        status: rows.some((r) => r.status === "running") ? "running" : rows.some((r) => r.status === "done") ? "done" : "idle",
        summary: run ? `${rows.filter((r) => r.status === "done").length}/${rows.filter((r) => r.status !== "idle").length} quotes received` : `${rows.length} suppliers · simulated`,
        activeCodes,
      },
    },
    worker("human:approver", POS.approver, {
      title: settings?.approvalMode === "human" ? "Approver (you)" : settings?.approvalMode === "autonomous" ? "Autonomous policy" : "Approval policy",
      tag: "Human in the loop",
      subtitle:
        run?.recommendation?.route === "auto"
          ? "auto-approves"
          : run?.state === "awaiting_approval"
            ? "waiting for a person"
            : settings?.approvalMode === "threshold"
              ? `≤ ${money(settings.autoApproveLimit)}`
              : undefined,
      icon: "approver",
      status: v("human:approver").status,
      meta: v("human:approver").meta,
      handles: ["t", "out"],
    }),
    worker("system:erp", erpPosition(suppliers.length), {
      title: po ? po.po_number : "Purchase orders",
      tag: settings?.inventorySource === "zoho_inventory" ? "Zoho Inventory" : "Simulated ERP",
      subtitle: po ? `${po.status}${po.status === "issued" && po.expected_at ? " · arriving soon" : ""}` : undefined,
      icon: "erp",
      status: v("system:erp").status,
      meta: v("system:erp").meta,
      handles: ["in", "tout"],
    }),
  ];

  const nodes: Node[] = raw.map((n) => (measured[n.id] ? { ...n, measured: measured[n.id] } : n));

  const edges: Edge[] = edgeSpecs(codes).map((e) => {
    const p = activeEdges.get(e.id);
    return {
      id: e.id,
      source: e.source,
      sourceHandle: e.sourceHandle,
      target: e.target,
      targetHandle: e.targetHandle,
      type: "pulse",
      data: { active: !!p, color: p?.color ?? "", reverse: p?.reverse ?? false, pulseKey: p?.key ?? "", offset: e.offset, label: e.label },
    };
  });

  // Re-fit only when the layout changes shape (number of suppliers).
  const layoutKey = useMemo(() => `layout-${codes.length}`, [codes.length]);

  return (
    <ReactFlow
      key={layoutKey}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      fitView
      fitViewOptions={{ padding: 0.08 }}
      minZoom={0.3}
      maxZoom={1.5}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      zoomOnScroll={false}
      preventScrolling={false}
      onNodeClick={(_, n) => LINKS[n.id] && router.push(LINKS[n.id])}
    >
      <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--border)" />
      <Controls showInteractive={false} position="bottom-right" />
    </ReactFlow>
  );
}
