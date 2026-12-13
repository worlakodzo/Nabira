"use client";

import { memo } from "react";
import { BaseEdge, Handle, Position, getSmoothStepPath, type EdgeProps, type Node, type NodeProps, type Edge } from "@xyflow/react";
import { Boxes, Database, Handshake, ShieldCheck, Star, Users, Warehouse } from "lucide-react";
import { cn } from "@/lib/cn";
import { PipelineBar, StatusIcon, type NodeStatus } from "@/components/ui";
import { NODE_W, ROW_H, type SupplierRow } from "./graph";

const ICONS = { simulator: Users, stock: Warehouse, inventory: Boxes, procurement: Handshake, approver: ShieldCheck, erp: Database };

export type WorkerData = {
  title: string;
  subtitle?: string;
  tag: string;
  icon: keyof typeof ICONS;
  status: NodeStatus;
  meta?: string;
  progress?: { index: number; status: NodeStatus };
  active: boolean;
  handles: string[];
};
export type WorkerNodeType = Node<WorkerData, "worker">;

type HandleDef = { id: string; type: "source" | "target"; position: Position; style?: React.CSSProperties };
const HANDLES: HandleDef[] = [
  { id: "in", type: "target", position: Position.Left },
  { id: "out", type: "source", position: Position.Right },
  { id: "t", type: "target", position: Position.Top },
  { id: "tout", type: "source", position: Position.Top, style: { left: "70%" } },
  { id: "b", type: "source", position: Position.Bottom },
  { id: "bin", type: "target", position: Position.Bottom, style: { left: "30%" } },
];

function Handles({ visible }: { visible: string[] }) {
  return (
    <>
      {HANDLES.map((h) => (
        <Handle key={h.id} id={h.id} type={h.type} position={h.position} isConnectable={false} style={{ ...h.style, opacity: visible.includes(h.id) ? 1 : 0 }} />
      ))}
    </>
  );
}

export const WorkerNode = memo(function WorkerNode({ data }: NodeProps<WorkerNodeType>) {
  const Icon = ICONS[data.icon];
  return (
    <div
      style={{ width: NODE_W }}
      className={cn(
        "rounded-lg border bg-surface px-3 py-2.5 shadow-sm transition-all duration-300",
        data.active ? "border-accent ring-4 ring-accent/15" : "border-border",
        data.status === "failed" && "border-danger/60",
      )}
    >
      <Handles visible={data.handles} />
      <div className="flex items-center gap-2">
        <StatusIcon status={data.status} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{data.title}</span>
        {data.meta && <span className="shrink-0 text-[11px] tabular-nums text-muted">{data.meta}</span>}
      </div>
      <div className="mt-1 flex items-center gap-1.5 pl-6 text-[11px] text-muted">
        <Icon className="h-3 w-3 shrink-0" />
        <span className="shrink-0">{data.tag}</span>
        {data.subtitle && <span className="min-w-0 truncate">· {data.subtitle}</span>}
      </div>
      {data.progress && data.progress.index >= 0 && <PipelineBar index={data.progress.index} status={data.progress.status} className="mt-2 pl-6" />}
    </div>
  );
});

export type MatrixData = { rows: SupplierRow[]; summary: string; status: NodeStatus; activeCodes: string[] };
export type MatrixNodeType = Node<MatrixData, "matrix">;

export const MatrixNode = memo(function MatrixNode({ data }: NodeProps<MatrixNodeType>) {
  return (
    <div style={{ width: NODE_W + 64 }} className="relative">
      {/* GitHub "Matrix:" tab */}
      <div className="inline-block rounded-t-md border border-b-0 border-border bg-surface px-2.5 py-1 text-[11px] font-semibold">Matrix: suppliers</div>
      <div className="rounded-lg rounded-tl-none border border-border bg-surface shadow-sm">
        <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
          <StatusIcon status={data.status} className="h-3.5 w-3.5" />
          <span className="text-[12px] font-medium">{data.summary}</span>
        </div>
        {data.rows.map((r, i) => (
          <div
            key={r.code}
            style={{ height: ROW_H }}
            className={cn(
              "relative flex items-center gap-2 px-3 text-[12px] transition-colors duration-300",
              i > 0 && "border-t border-border/60",
              data.activeCodes.includes(r.code) && "bg-accent-soft/60",
              r.status === "idle" && "opacity-55",
            )}
          >
            <Handle id={`in-${r.code}`} type="target" position={Position.Left} isConnectable={false} style={{ top: ROW_H / 2, opacity: r.status === "idle" ? 0 : 1 }} />
            <StatusIcon status={r.status} className="h-3.5 w-3.5" />
            <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
            {r.selected && <Star className="h-3 w-3 shrink-0 fill-warning text-warning" aria-label="selected" />}
            <span className="shrink-0 text-[11px] tabular-nums text-muted">{r.detail}</span>
          </div>
        ))}
      </div>
      <Handle id="bin" type="target" position={Position.Bottom} isConnectable={false} style={{ left: "70%" }} />
      <Handle id="bout" type="source" position={Position.Bottom} isConnectable={false} style={{ left: "25%" }} />
    </div>
  );
});

export type LaneData = { label: string };
export type LaneNodeType = Node<LaneData, "lane">;

export const LaneNode = memo(function LaneNode({ data }: NodeProps<LaneNodeType>) {
  return <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{data.label}</div>;
});

export type PulseData = { active: boolean; color: string; reverse: boolean; pulseKey: string; offset?: number; label?: string };
export type PulseEdgeType = Edge<PulseData, "pulse">;

export const PulseEdge = memo(function PulseEdge(props: EdgeProps<PulseEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data } = props;
  const [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 12, offset: data?.offset ?? 24 });
  const active = !!data?.active;
  return (
    <>
      <BaseEdge
        path={path}
        style={{
          stroke: active ? data!.color : "var(--border)",
          strokeWidth: active ? 2.25 : 1.5,
          strokeDasharray: active ? undefined : "5 5",
          transition: "stroke 300ms",
        }}
      />
      {active && (
        <circle key={data!.pulseKey} r={4.5} fill={data!.color}>
          <animateMotion dur="1.1s" repeatCount="1" fill="freeze" path={path} keyPoints={data!.reverse ? "1;0" : "0;1"} keyTimes="0;1" calcMode="linear" />
        </circle>
      )}
      {data?.label && !active && (
        <text x={labelX} y={labelY - 6} textAnchor="middle" className="fill-[var(--text-muted)] text-[10px]" style={{ pointerEvents: "none" }}>
          {data.label}
        </text>
      )}
    </>
  );
});
