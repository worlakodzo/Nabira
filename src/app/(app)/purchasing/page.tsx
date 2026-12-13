"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PackageCheck, ShieldCheck, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/cn";
import { usePurchaseOrders, useRuns, useWorldAction } from "@/lib/hooks";
import { useWorld } from "@/components/world";
import { ago, money, qty, stateLabel, strategyLabel } from "@/lib/format";
import { Badge, Button, EmptyState, ErrorBanner, PageHeader, SimulatedBadge, SkeletonRows, StatusIcon, Tabs, runStatusOf, table } from "@/components/ui";

type Tab = "approvals" | "runs" | "orders";

export default function PurchasingPage() {
  return (
    <Suspense>
      <Purchasing />
    </Suspense>
  );
}

function Purchasing() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (params.get("tab") as Tab) ?? "approvals";
  const { data: runs, error, refetch } = useRuns({ limit: 100 });
  const { data: pos } = usePurchaseOrders();
  const waiting = (runs ?? []).filter((r) => r.state === "awaiting_approval");
  const receipts = (runs ?? []).filter((r) => r.state === "awaiting_goods_receipt");

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Purchasing" subtitle="Every replenishment run, the purchases waiting for a decision, and the orders placed." />
      <Tabs
        value={tab}
        onChange={(t) => router.replace(`/purchasing?tab=${t}`)}
        tabs={[
          { value: "approvals", label: "Approvals", count: waiting.length + receipts.length },
          { value: "runs", label: "Runs", count: runs?.filter((r) => r.status === "active").length },
          { value: "orders", label: "Purchase orders" },
        ]}
      />
      <ErrorBanner error={error} onRetry={refetch} />

      {tab === "approvals" && (
        <div className="space-y-6">
          <Inbox title="Awaiting approval" empty="No purchases are waiting for a decision." rows={waiting} kind="approval" loading={!runs} />
          <Inbox title="Awaiting delivery" empty="No deliveries to confirm." rows={receipts} kind="receipt" loading={!runs} />
        </div>
      )}

      {tab === "runs" && (
        <div className={table.wrap}>
          {!runs ? (
            <SkeletonRows />
          ) : runs.length === 0 ? (
            <EmptyState icon={<ShoppingCart className="h-6 w-6" />} title="No runs yet">A run starts when an item reaches its reorder point.</EmptyState>
          ) : (
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Run</th>
                  <th className={table.th}>Item</th>
                  <th className={cn(table.th, "text-right")}>Quantity</th>
                  <th className={table.th}>Supplier</th>
                  <th className={cn(table.th, "text-right")}>Total</th>
                  <th className={cn(table.th, "text-right")}>Saved</th>
                  <th className={table.th}>Status</th>
                  <th className={table.th}>Started</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className={cn(table.tr, "cursor-pointer")} onClick={() => router.push(`/purchasing/runs/${r.id}`)}>
                    <td className={cn(table.td, "font-medium")}>#{r.run_number}</td>
                    <td className={table.td}>
                      {r.item_name}
                      <div className="font-mono text-xs text-muted">{r.sku}</div>
                    </td>
                    <td className={cn(table.td, table.num)}>
                      {qty(r.request.recommended_purchase_quantity)} {r.unit}
                    </td>
                    <td className={table.td}>{r.supplier_name ?? <span className="text-muted">—</span>}</td>
                    <td className={cn(table.td, table.num)}>{r.total ? money(r.total) : "—"}</td>
                    <td className={cn(table.td, table.num, r.savings ? "text-success" : "text-muted")}>{r.savings ? money(r.savings) : "—"}</td>
                    <td className={table.td}>
                      <span className="flex items-center gap-1.5">
                        <StatusIcon status={runStatusOf(r.state, r.status)} className="h-3.5 w-3.5" />
                        {stateLabel(r.state)}
                      </span>
                    </td>
                    <td className={cn(table.td, "text-muted")}>{ago(r.started_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "orders" && (
        <div className={table.wrap}>
          {!pos ? (
            <SkeletonRows />
          ) : pos.length === 0 ? (
            <EmptyState icon={<ShoppingCart className="h-6 w-6" />} title="No purchase orders yet">Orders appear here after a purchase is approved.</EmptyState>
          ) : (
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>PO</th>
                  <th className={table.th}>Supplier</th>
                  <th className={table.th}>Item</th>
                  <th className={cn(table.th, "text-right")}>Quantity</th>
                  <th className={cn(table.th, "text-right")}>Unit price</th>
                  <th className={cn(table.th, "text-right")}>Total</th>
                  <th className={table.th}>Status</th>
                  <th className={table.th}>System</th>
                  <th className={table.th}>Created</th>
                </tr>
              </thead>
              <tbody>
                {pos.map((p) => (
                  <tr key={p.id} className={cn(table.tr, "cursor-pointer")} onClick={() => router.push(`/purchasing/runs/${p.run_id}`)}>
                    <td className={cn(table.td, "font-mono text-xs font-medium")}>{p.po_number}</td>
                    <td className={table.td}>{p.supplier_name}</td>
                    <td className={table.td}>{p.item_name}</td>
                    <td className={cn(table.td, table.num)}>
                      {qty(p.quantity)} {p.unit}
                    </td>
                    <td className={cn(table.td, table.num)}>{money(p.unit_price)}</td>
                    <td className={cn(table.td, table.num, "font-medium")}>{money(p.total_amount)}</td>
                    <td className={table.td}>
                      <Badge tone={p.status === "received" ? "success" : p.status === "issued" ? "info" : "neutral"}>{p.status}</Badge>
                    </td>
                    <td className={table.td}>{p.external_system ? <Badge tone="info">Zoho {p.external_po_id}</Badge> : <SimulatedBadge />}</td>
                    <td className={cn(table.td, "text-muted")}>{ago(p.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

function Inbox({ title, empty, rows, kind, loading }: { title: string; empty: string; rows: NonNullable<ReturnType<typeof useRuns>["data"]>; kind: "approval" | "receipt"; loading: boolean }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {loading ? (
        <SkeletonRows rows={2} />
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted">{empty}</div>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <InboxRow key={r.id} run={r} kind={kind} />
          ))}
        </div>
      )}
    </section>
  );
}

type RunRow = NonNullable<ReturnType<typeof useRuns>["data"]>[number];

/** The whole card opens the run; the quick action (sandbox only) acts without leaving the list. */
function InboxRow({ run: r, kind }: { run: RunRow; kind: "approval" | "receipt" }) {
  const { isSandbox } = useWorld();
  const receive = useWorldAction<{ received_qty?: number }>("POST", `/runs/${r.id}/receipt`);
  return (
    <div className="relative rounded-lg border border-border bg-surface transition-colors hover:border-accent/50">
      <Link href={`/purchasing/runs/${r.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <ShieldCheck className={cn("h-5 w-5", kind === "approval" ? "text-warning" : "text-info")} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {kind === "approval" ? "Approve" : "Confirm delivery of"} {qty(r.request.recommended_purchase_quantity)} {r.unit} of {r.item_name}
                </div>
                <div className="text-xs text-muted">
                  Run #{r.run_number} · {r.supplier_name} · {strategyLabel(r.strategy)}
                  {r.approval_route === "auto" && kind === "approval" ? " · the policy will approve this shortly" : ""}
                </div>
              </div>
              <div className="text-right">
                <div className="font-semibold tabular-nums">{money(r.total)}</div>
                {r.savings ? <div className="text-xs text-success">saved {money(r.savings)}</div> : null}
              </div>
              <span className="text-xs text-muted">waiting {ago(r.state_entered_at).replace(" ago", "")}</span>
              {/* room for the quick action, which sits above the link */}
              {kind === "receipt" && isSandbox && <span className="w-[136px] shrink-0" aria-hidden />}
      </Link>
      {kind === "receipt" && isSandbox && (
        <div className="absolute right-4 top-1/2 flex -translate-y-1/2 flex-col items-end gap-1">
          <Button
            size="sm"
            variant="primary"
            loading={receive.isPending}
            onClick={() => receive.mutate({})}
            title={`Confirm all ${qty(r.request.recommended_purchase_quantity)} ${r.unit} arrived. For a partial delivery, open the run.`}
          >
            <PackageCheck className="h-3.5 w-3.5" /> Confirm receipt
          </Button>
          {receive.error && <span className="max-w-[220px] text-right text-[11px] text-danger">{(receive.error as Error).message}</span>}
        </div>
      )}
    </div>
  );
}
