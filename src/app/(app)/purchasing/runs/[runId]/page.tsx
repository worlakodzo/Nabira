"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, MessageSquareQuote, Package, Sparkles, Star, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorld } from "@/components/world";
import { useNow, useRun, useWorldAction } from "@/lib/hooks";
import { ACTOR_LABEL, clock, duration, money, qty, stateLabel, strategyLabel } from "@/lib/format";
import { api, w, type Quote, type RunDetail } from "@/lib/api";
import { Markdown } from "@/components/ui/Markdown";
import { PIPELINE } from "@/domain/stateMachine";
import type { RunState } from "@/domain/types";
import { Badge, Button, Card, ErrorBanner, Field, Input, PipelineBar, Select, SimulatedBadge, Skeleton, StatusIcon, runStatusOf, table, type NodeStatus } from "@/components/ui";
import { pipelineFor } from "@/components/live/graph";

export default function RunPage() {
  const { runId } = useParams<{ runId: string }>();
  const { data: run, error, refetch } = useRun(runId);
  const now = useNow(1000);

  if (error) return <ErrorBanner error={error} onRetry={refetch} />;
  if (!run) return <Skeleton className="h-[70vh]" />;

  const status = runStatusOf(run.state, run.status);
  const bar = pipelineFor(run);
  const end = run.completed_at ? new Date(run.completed_at).getTime() : now;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div>
        <Link href="/purchasing?tab=runs" className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
          <ArrowLeft className="h-3.5 w-3.5" /> Purchasing
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <StatusIcon status={status} className="h-5 w-5" />
          <h1 className="text-xl font-semibold tracking-tight">
            Run #{run.run_number} · {run.item.name}
          </h1>
          <Badge tone={status === "done" ? "success" : status === "failed" ? "danger" : status === "waiting" ? "warning" : "info"}>{stateLabel(run.state)}</Badge>
        </div>
        <p className="mt-1 text-sm text-muted">
          {qty(run.request.recommended_purchase_quantity)} {run.item.unit} requested at {qty(run.request.current_quantity)} on hand (reorder point {qty(run.request.reorder_point)}, target{" "}
          {qty(run.request.target_quantity)}) · {strategyLabel(run.strategy)} · {duration(end - new Date(run.started_at).getTime())}
        </p>
        <PipelineBar index={bar.index} status={bar.status} className="mt-3 max-w-xl" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Steps run={run} />
        <div className="min-w-0 space-y-4">
          {run.last_error && <ErrorBanner error={new Error(run.last_error)} />}
          <Decision run={run} />
          <Quotes run={run} />
          <PurchaseOrderCard run={run} />
          <Timeline run={run} />
        </div>
      </div>
    </div>
  );
}

/** GitHub-style job list: one row per pipeline segment with timing. */
function Steps({ run }: { run: RunDetail }) {
  const bar = pipelineFor(run);
  return (
    <Card title="Steps" className="h-fit lg:sticky lg:top-20">
      <ol className="py-1">
        {PIPELINE.map((p, i) => {
          const status: NodeStatus = i < bar.index || bar.status === "done" ? "done" : i === bar.index ? bar.status : "queued";
          const enter = run.transitions.find((t) => p.states.includes(t.to_state as RunState));
          const skipped = p.key === "negotiate" && !run.transitions.some((t) => t.to_state === "negotiating") && i < bar.index;
          return (
            <li key={p.key} className="flex items-center gap-2.5 px-4 py-2 text-sm">
              <StatusIcon status={skipped ? "idle" : status} />
              <span className={cn("flex-1", status === "queued" && "text-muted")}>
                {p.label}
                {skipped && <span className="text-xs text-muted"> · not needed</span>}
              </span>
              {enter && <span className="text-xs tabular-nums text-muted">{clock(enter.at)}</span>}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function Decision({ run }: { run: RunDetail }) {
  const world = useWorld();
  const rec = run.recommendation;
  const decide = useWorldAction<{ decision: string; reason?: string; strategy?: string }>("POST", `/runs/${run.id}/approval`);
  const [mode, setMode] = useState<"none" | "reject" | "changes">("none");
  const [reason, setReason] = useState("");
  const [strategy, setStrategy] = useState(run.strategy === "lowest_price" ? "fastest_delivery" : "lowest_price");

  if (!rec?.winner) {
    return run.status === "failed" ? (
      <Card title="Recommendation">
        <p className="px-4 py-3 text-sm text-muted">{rec?.reasons[0] ?? "No recommendation: the run stopped before quotes were compared."}</p>
      </Card>
    ) : null;
  }
  const winner = rec.winner;
  const waiting = run.state === "awaiting_approval";
  const approval = run.approvals.at(-1);

  return (
    <Card
      title="Recommendation"
      actions={rec.route && <Badge tone={rec.route === "auto" ? "accent" : "warning"}>{rec.route === "auto" ? "Policy approves" : "Needs a person"}</Badge>}
    >
      <div className="grid gap-4 p-4 md:grid-cols-[1fr_auto]">
        <div>
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 fill-warning text-warning" />
            <span className="text-base font-semibold">{run.recommended_supplier?.name}</span>
          </div>
          <div className="mt-1 text-sm">
            {qty(rec.requestedQty)} {run.item.unit} × {money(winner.unitPrice)} = <span className="font-semibold">{money(winner.totalPrice)}</span> · delivery in {winner.leadDays} days
          </div>
          {!!rec.savings && <div className="mt-1 text-sm text-success">Negotiation saved {money(rec.savings)}.</div>}
          <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-muted">
            {rec.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <AgentNote runId={run.id} winnerKey={`${winner.supplierId}:${winner.unitPrice}:${rec.strategy}:${approval?.decision ?? "pending"}`} />
          {rec.routeReason && <p className="mt-3 rounded-md bg-surface-muted px-3 py-2 text-xs text-muted">Approval policy: {rec.routeReason}</p>}
        </div>
        {approval && !waiting && (
          <div className="self-start rounded-md border border-border px-3 py-2 text-sm">
            <div className="flex items-center gap-1.5 font-medium">
              {approval.decision === "approved" ? <Check className="h-4 w-4 text-success" /> : <X className="h-4 w-4 text-danger" />}
              <span className="capitalize">{approval.decision.replace("_", " ")}</span>
            </div>
            <div className="text-xs text-muted">
              by {approval.decided_by === "policy:auto" ? "approval policy" : approval.decided_by === "visitor" ? "you" : approval.decided_by} · {clock(approval.decided_at)}
            </div>
            {approval.reason && <div className="mt-1 text-xs text-muted">“{approval.reason}”</div>}
          </div>
        )}
      </div>

      {waiting && (
        <div className="border-t border-border bg-surface-muted/60 px-4 py-3">
          {!world.isSandbox ? (
            <p className="text-sm text-muted">
              {rec.route === "auto" ? "The approval policy will approve this in a few seconds." : "Waiting for a person."} In your sandbox, you make this call.{" "}
              <button className="text-accent hover:underline" onClick={() => world.openSandbox()}>
                Open my sandbox
              </button>
            </p>
          ) : mode === "none" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" loading={decide.isPending} onClick={() => decide.mutate({ decision: "approved" })}>
                <Check className="h-4 w-4" /> Approve {money(winner.totalPrice)}
              </Button>
              <Button onClick={() => setMode("changes")}>Request changes</Button>
              <Button variant="danger" onClick={() => setMode("reject")}>
                Reject
              </Button>
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="grid gap-2 sm:grid-cols-2">
                {mode === "changes" && (
                  <Field label="Re-rank by">
                    <Select value={strategy} onChange={(e) => setStrategy(e.target.value as typeof strategy)}>
                      <option value="lowest_price">Lowest price</option>
                      <option value="fastest_delivery">Fastest delivery</option>
                      <option value="best_value">Best overall value</option>
                    </Select>
                  </Field>
                )}
                <Field label={mode === "reject" ? "Reason (optional)" : "Note (optional)"}>
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
                </Field>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => setMode("none")}>Back</Button>
                <Button
                  variant={mode === "reject" ? "danger" : "primary"}
                  loading={decide.isPending}
                  onClick={() =>
                    decide.mutate(
                      mode === "reject" ? { decision: "rejected", reason: reason || undefined } : { decision: "changes_requested", strategy, reason: reason || undefined },
                      { onSuccess: () => setMode("none") },
                    )
                  }
                >
                  {mode === "reject" ? "Reject purchase" : "Re-rank"}
                </Button>
              </div>
            </div>
          )}
          {decide.error && <p className="mt-2 text-xs text-danger">{(decide.error as Error).message}</p>}
        </div>
      )}
    </Card>
  );
}

/** The Procurement Agent's own explanation (Claude on Bedrock), generated once and cached on the run. */
function AgentNote({ runId, winnerKey }: { runId: string; winnerKey: string }) {
  const { worldId } = useWorld();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["world", worldId, "explain", runId, winnerKey],
    queryFn: () => api<{ text: string | null; model?: string; reason?: string }>(w(worldId, `/runs/${runId}/explain`), { method: "POST" }),
    staleTime: Infinity,
    retry: false,
  });
  if (isError || (data && !data.text)) return null;
  return (
    <div className="mt-3 rounded-md border border-accent/25 bg-accent-soft/40 px-3 py-2.5 text-sm">
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-accent">
        <Sparkles className="h-3.5 w-3.5" /> Procurement Agent&apos;s note
        <span className="font-normal text-muted">· AI · numbers from the engine</span>
      </div>
      {isLoading ? <span className="text-muted">Writing a note…</span> : <Markdown text={data!.text!} />}
    </div>
  );
}

function Quotes({ run }: { run: RunDetail }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!run.rfqs.length) return null;
  const round1 = run.quotes.filter((q) => q.round === 1);
  const round2 = run.quotes.filter((q) => q.round === 2);
  const rows = run.rfqs.map((rfq) => ({ rfq, q: round1.find((q) => q.supplier_id === rfq.supplier_id) }));
  const rankOf = (supplierId: string, q?: Quote) => round2.find((x) => x.supplier_id === supplierId)?.rank ?? q?.rank ?? 99;
  rows.sort((a, b) => rankOf(a.rfq.supplier_id, a.q) - rankOf(b.rfq.supplier_id, b.q));

  return (
    <Card title="Quotes" actions={<SimulatedBadge />}>
      <div className="overflow-x-auto">
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>Rank</th>
              <th className={table.th}>Supplier</th>
              <th className={cn(table.th, "text-right")}>Unit price</th>
              <th className={cn(table.th, "text-right")}>Total</th>
              <th className={cn(table.th, "text-right")}>Available</th>
              <th className={cn(table.th, "text-right")}>Lead</th>
              <th className={table.th}>Score</th>
              <th className={table.th}>Read by</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ rfq, q }) => {
              const neg = round2.find((x) => x.supplier_id === rfq.supplier_id);
              const excluded = q?.score?.can_fulfil === false;
              return (
                <QuoteRow key={rfq.id} name={rfq.supplier_name} q={q} neg={neg} excluded={excluded} unit={run.item.unit} winner={run.recommended_supplier?.id === rfq.supplier_id} open={open === rfq.id} onToggle={() => setOpen(open === rfq.id ? null : rfq.id)} />
              );
            })}
          </tbody>
        </table>
      </div>
      {round2.length > 0 && <Negotiation run={run} />}
      {run.recommendation && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted">
          Score = price {Math.round(run.recommendation.weights.price * 100)}% · delivery {Math.round(run.recommendation.weights.delivery * 100)}% · availability{" "}
          {Math.round(run.recommendation.weights.availability * 100)}% ({strategyLabel(run.recommendation.strategy)}). Calculated by the engine, not the model.
        </p>
      )}
    </Card>
  );
}

function QuoteRow({ name, q, neg, excluded, unit, winner, open, onToggle }: { name: string; q?: Quote; neg?: Quote; excluded: boolean; unit: string; winner: boolean; open: boolean; onToggle: () => void }) {
  const price = neg?.unit_price ?? q?.unit_price;
  // after negotiation the round-2 quote carries the current score and rank
  const scored = neg ?? q;
  return (
    <>
      <tr className={cn(table.tr, "cursor-pointer", excluded && "opacity-60", winner && "bg-accent-soft/40")} onClick={onToggle}>
        <td className={table.td}>{scored?.rank ? <span className="font-semibold">#{scored.rank}</span> : <span className="text-xs text-muted">{q ? "—" : "…"}</span>}</td>
        <td className={table.td}>
          <div className="flex items-center gap-1.5 font-medium">
            {winner && <Star className="h-3.5 w-3.5 fill-warning text-warning" />}
            {name}
          </div>
          {excluded && <div className="text-xs text-danger">Can&apos;t supply the full quantity</div>}
          {!q && <div className="text-xs text-muted">RFQ sent, waiting for a reply</div>}
        </td>
        <td className={cn(table.td, table.num)}>
          {price !== null && price !== undefined ? money(price) : "—"}
          {neg && neg.unit_price !== q?.unit_price && <div className="text-xs text-muted line-through">{money(q?.unit_price)}</div>}
        </td>
        <td className={cn(table.td, table.num)}>{money(neg?.total_price ?? q?.total_price)}</td>
        <td className={cn(table.td, table.num)}>
          {qty(q?.available_qty)} <span className="text-xs text-muted">{unit}</span>
        </td>
        <td className={cn(table.td, table.num)}>{q?.lead_days !== null && q?.lead_days !== undefined ? `${q.lead_days} d` : "—"}</td>
        <td className={table.td}>{scored?.score?.total !== undefined ? <ScoreBar score={scored.score as Required<NonNullable<Quote["score"]>>} /> : "—"}</td>
        <td className={table.td}>{q?.parsed_by ? <Badge tone={q.parsed_by === "ai" ? "accent" : "neutral"}>{q.parsed_by === "ai" ? "AI" : "Rules"}</Badge> : "—"}</td>
      </tr>
      {open && q && (
        <tr>
          <td colSpan={8} className="border-b border-border bg-surface-muted px-4 py-3">
            <div className="flex gap-2 text-xs text-muted">
              <MessageSquareQuote className="h-4 w-4 shrink-0" />
              <span>What {name} wrote (simulated):</span>
            </div>
            <pre className="mt-1.5 whitespace-pre-wrap rounded-md border border-border bg-surface p-3 font-sans text-sm">{q.raw_text}</pre>
            {q.terms && <p className="mt-2 text-xs text-muted">Terms read: {q.terms}</p>}
          </td>
        </tr>
      )}
    </>
  );
}

function ScoreBar({ score }: { score: { price: number; delivery: number; availability: number; total: number } }) {
  return (
    <div className="w-28" title={`price ${score.price} · delivery ${score.delivery} · availability ${score.availability}`}>
      <div className="text-xs font-medium tabular-nums">{score.total.toFixed(3)}</div>
      <div className="mt-0.5 h-1 rounded-full bg-border">
        <div className="h-1 rounded-full bg-accent" style={{ width: `${Math.min(100, score.total * 100)}%` }} />
      </div>
    </div>
  );
}

function Negotiation({ run }: { run: RunDetail }) {
  const ask = run.events.find((e) => e.kind === "negotiation_sent");
  const reply = run.events.find((e) => e.kind === "negotiation_reply");
  if (!ask) return null;
  return (
    <div className="space-y-2 border-t border-border px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Negotiation · one round</div>
      <Bubble who={ask.data?.written_by === "ai" ? "Procurement Agent · written by AI" : "Procurement Agent"} text={ask.detail ?? ask.label} mine />
      {reply && <Bubble who={reply.label.split(" came down")[0].split(" held")[0]} text={reply.detail ?? reply.label} />}
      {reply && <div className={cn("text-sm", reply.level === "success" ? "text-success" : "text-muted")}>{reply.label}</div>}
    </div>
  );
}

function Bubble({ who, text, mine }: { who: string; text: string; mine?: boolean }) {
  return (
    <div className={cn("max-w-[85%] rounded-lg px-3 py-2 text-sm", mine ? "ml-auto bg-accent-soft" : "bg-surface-muted")}>
      <div className="mb-0.5 text-[11px] font-medium text-muted">{who}</div>
      {text}
    </div>
  );
}

function PurchaseOrderCard({ run }: { run: RunDetail }) {
  const world = useWorld();
  const po = run.purchase_order;
  const receive = useWorldAction<{ received_qty?: number }>("POST", `/runs/${run.id}/receipt`);
  const [partial, setPartial] = useState("");
  if (!po) return null;
  const awaiting = run.state === "awaiting_goods_receipt";
  return (
    <Card title={`Purchase order ${po.po_number}`} actions={po.external_system ? <Badge tone="info">Zoho {po.external_po_id}</Badge> : <SimulatedBadge />}>
      <div className="grid gap-3 p-4 text-sm sm:grid-cols-4">
        <Kv k="Quantity" v={`${qty(po.quantity)} ${run.item.unit}`} />
        <Kv k="Unit price" v={money(po.unit_price)} />
        <Kv k="Total" v={money(po.total_amount)} />
        <Kv k="Status" v={<Badge tone={po.status === "received" ? "success" : "info"}>{po.status}</Badge>} />
        {po.expected_at && <Kv k="Expected" v={clock(po.expected_at)} />}
        {po.received_at && <Kv k="Received" v={`${qty(po.received_qty)} at ${clock(po.received_at)}`} />}
        {po.external_error && <div className="text-xs text-danger sm:col-span-4">ERP: {po.external_error}</div>}
      </div>
      {awaiting && (
        <div className="flex flex-wrap items-end gap-2 border-t border-border bg-surface-muted/60 px-4 py-3">
          {world.isSandbox ? (
            <>
              <Package className="mb-1.5 h-5 w-5 text-info" />
              <div className="mr-auto text-sm">Has the delivery arrived? Stock only goes up once you confirm it.</div>
              <Field label="Received (optional)">
                <Input type="number" min={1} placeholder={String(po.quantity)} value={partial} onChange={(e) => setPartial(e.target.value)} className="w-28" />
              </Field>
              <Button variant="primary" loading={receive.isPending} onClick={() => receive.mutate(partial ? { received_qty: Number(partial) } : {})}>
                Confirm receipt
              </Button>
              {receive.error && <p className="w-full text-xs text-danger">{(receive.error as Error).message}</p>}
            </>
          ) : (
            <p className="text-sm text-muted">A simulated receiving clerk confirms the delivery once the lead time has passed.</p>
          )}
        </div>
      )}
    </Card>
  );
}

function Kv({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted">{k}</div>
      <div className="font-medium">{v}</div>
    </div>
  );
}

function Timeline({ run }: { run: RunDetail }) {
  return (
    <Card title="Everything that happened">
      <ol className="divide-y divide-border/70">
        {run.events.map((e) => (
          <li key={e.id} className="flex gap-3 px-4 py-2 text-sm">
            <span className="w-16 shrink-0 text-xs tabular-nums text-muted">{clock(e.at)}</span>
            <span className="min-w-0">
              <span className="font-medium">{ACTOR_LABEL[e.actor] ?? e.actor}</span> · {e.label}
              {e.detail && <span className="mt-0.5 block whitespace-pre-line text-xs text-muted">{e.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
