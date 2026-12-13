"use client";

import Link from "next/link";
import { useState } from "react";
import { Archive, Boxes, Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorld } from "@/components/world";
import { useItem, useItems, useSummary, useWorldAction } from "@/lib/hooks";
import { ago, money, qty, stateLabel } from "@/lib/format";
import type { Item, ItemDetail } from "@/lib/api";
import { Badge, Button, Drawer, EmptyState, ErrorBanner, Field, Input, Modal, PageHeader, Select, SkeletonRows, SourceBadge, StockBadge, table } from "@/components/ui";

export default function InventoryPage() {
  const world = useWorld();
  const { data: summary } = useSummary();
  const { data: items, error, refetch } = useItems();
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<"all" | "attention">("all");

  const source = summary?.settings.inventorySource ?? "internal";
  const isInternal = source === "internal";
  const shown = (items ?? []).filter((i) => filter === "all" || i.status !== "healthy");

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Inventory"
        subtitle="Stock the Inventory Agent watches. Reorder points and targets are Nabira's own settings, never written back to a connected system."
        actions={
          isInternal && (
            <Button variant="primary" onClick={() => (world.isSandbox ? setAdding(true) : world.openSandbox())} title={world.isSandbox ? undefined : "Add items in your sandbox"}>
              <Plus className="h-4 w-4" /> Add item
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-surface px-4 py-2.5 text-sm">
        <span className="text-muted">Source</span>
        <span className="flex items-center gap-2 font-medium">
          <Boxes className="h-4 w-4 text-accent" />
          {isInternal ? "Nabira inventory (internal)" : source === "zoho_inventory" ? "Zoho Inventory" : "CSV import"}
        </span>
        {isInternal ? <Badge tone="success">Default</Badge> : <Badge tone="info">Connected</Badge>}
        <span className="text-xs text-muted">
          Change in Settings · connect others on{" "}
          <Link href="/integrations" className="text-accent hover:underline">
            Integrations
          </Link>
        </span>
        <div className="ml-auto flex rounded-md border border-border p-0.5 text-xs">
          {(["all", "attention"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cn("rounded px-2 py-0.5", filter === f ? "bg-hover font-medium" : "text-muted")}>
              {f === "all" ? `All (${items?.length ?? 0})` : `Needs attention (${(items ?? []).filter((i) => i.status !== "healthy").length})`}
            </button>
          ))}
        </div>
      </div>

      <ErrorBanner error={error} onRetry={refetch} />

      <div className={table.wrap}>
        {!items ? (
          <SkeletonRows />
        ) : shown.length === 0 ? (
          <EmptyState icon={<Boxes className="h-6 w-6" />} title={filter === "all" ? "No items yet" : "Nothing needs attention"}>
            {filter === "all" ? "Add an item to start monitoring it." : "Every item is above its reorder point."}
          </EmptyState>
        ) : (
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>Item</th>
                <th className={table.th}>SKU</th>
                <th className={cn(table.th, "text-right")}>On hand</th>
                <th className={cn(table.th, "text-right")}>Reorder point</th>
                <th className={cn(table.th, "text-right")}>Target</th>
                <th className={cn(table.th, "text-right")}>Days of cover</th>
                <th className={table.th}>Status</th>
                <th className={table.th}>Source</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id} className={cn(table.tr, "cursor-pointer")} onClick={() => setSelected(i.id)}>
                  <td className={table.td}>
                    <div className="font-medium">{i.name}</div>
                    <div className="text-xs text-muted">{i.category}</div>
                  </td>
                  <td className={cn(table.td, "whitespace-nowrap font-mono text-xs")}>{i.sku}</td>
                  <td className={cn(table.td, table.num)}>
                    <StockLevel item={i} />
                  </td>
                  <td className={cn(table.td, table.num, "text-muted")}>{qty(i.reorder_point)}</td>
                  <td className={cn(table.td, table.num, "text-muted")}>{qty(i.target_level)}</td>
                  <td className={cn(table.td, table.num)}>{i.days_of_cover === null ? "—" : `${i.days_of_cover.toFixed(1)} d`}</td>
                  <td className={table.td}>
                    <div className="flex items-center gap-1.5">
                      <StockBadge status={i.status} />
                      {i.active_run && (
                        <Link href={`/purchasing/runs/${i.active_run.id}`} onClick={(e) => e.stopPropagation()} className="text-xs text-accent hover:underline">
                          #{i.active_run.run_number}
                        </Link>
                      )}
                    </div>
                  </td>
                  <td className={table.td}>
                    <SourceBadge source={i.source} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">Days of cover = stock ÷ simulated daily sales. Demo items and prices are fictional.</p>

      <ItemDrawer itemId={selected} onClose={() => setSelected(null)} />
      <AddItemModal open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function StockLevel({ item }: { item: Item }) {
  const pct = Math.min(100, (item.available_qty / Math.max(item.target_level, 1)) * 100);
  const reorderPct = Math.min(100, (item.reorder_point / Math.max(item.target_level, 1)) * 100);
  return (
    <div className="ml-auto w-28">
      <div className="text-sm font-medium">
        {qty(item.available_qty)} <span className="text-xs font-normal text-muted">{item.unit}</span>
      </div>
      <div className="relative mt-1 h-1 rounded-full bg-border">
        <div className={cn("h-1 rounded-full", item.status === "healthy" ? "bg-success" : item.status === "out" ? "bg-danger" : "bg-warning")} style={{ width: `${pct}%` }} />
        <div className="absolute -top-0.5 h-2 w-px bg-text/50" style={{ left: `${reorderPct}%` }} title="Reorder point" />
      </div>
    </div>
  );
}

function ItemDrawer({ itemId, onClose }: { itemId: string | null; onClose: () => void }) {
  const { data: item } = useItem(itemId);
  const world = useWorld();
  const [showRaw, setShowRaw] = useState(false);
  return (
    <Drawer open={!!itemId} onClose={onClose} title={item?.name ?? "Item"} subtitle={item && <span className="font-mono text-xs">{item.sku}</span>}>
      {!item ? (
        <SkeletonRows rows={4} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-2">
            <Mini label="On hand" value={`${qty(item.available_qty)} ${item.unit}`} />
            <Mini label="Reorder at" value={qty(item.reorder_point)} />
            <Mini label="Target" value={qty(item.target_level)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StockBadge status={item.status} />
            <SourceBadge source={item.source} />
            {item.unit_cost !== null && <Badge>{money(item.unit_cost)} / {item.unit.replace(/s$/, "")}</Badge>}
            {item.days_of_cover !== null && <Badge>{item.days_of_cover.toFixed(1)} days of cover</Badge>}
          </div>

          <Block title="Stock over time">
            <Sparkline item={item} />
          </Block>

          {world.isSandbox ? (
            <>
              <Thresholds key={item.id} item={item} />
              {item.source === "internal" && <Adjust key={item.id} item={item} />}
            </>
          ) : (
            <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-muted">Open your sandbox to change thresholds or adjust stock.</p>
          )}

          <Block title="Replenishment runs">
            {item.runs.length === 0 ? (
              <p className="text-sm text-muted">None yet.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {item.runs.map((r) => (
                  <li key={r.id} className="flex items-center justify-between py-1.5">
                    <Link href={`/purchasing/runs/${r.id}`} className="text-accent hover:underline">
                      Run #{r.run_number}
                    </Link>
                    <span className="text-muted">
                      {stateLabel(r.state)} · {ago(r.started_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Block>

          {item.adjustments.length > 0 && (
            <Block title="Stock adjustments">
              <ul className="divide-y divide-border text-sm">
                {item.adjustments.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span>
                      <span className={a.delta > 0 ? "text-success" : "text-danger"}>{a.delta > 0 ? `+${qty(a.delta)}` : qty(a.delta)}</span>{" "}
                      <span className="text-muted">{a.reason.replace(/_/g, " ")}</span>
                      {a.note && <span className="text-muted"> — {a.note}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-muted">{ago(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          <Block title="Record">
            {item.source === "internal" ? (
              <p className="text-sm text-muted">Internal record: Nabira is the system of record for this item.</p>
            ) : (
              <>
                <button className="text-sm text-accent hover:underline" onClick={() => setShowRaw(!showRaw)}>
                  {showRaw ? "Hide" : "Show"} raw record from {item.source === "zoho" ? "Zoho" : "CSV"}
                </button>
                {showRaw && <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-surface-muted p-3 text-xs">{JSON.stringify(item.raw, null, 2)}</pre>}
              </>
            )}
          </Block>

          {world.isSandbox && item.source === "internal" && <ArchiveButton item={item} onDone={onClose} />}
        </div>
      )}
    </Drawer>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border px-3 py-2">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Sparkline({ item }: { item: ItemDetail }) {
  const pts = item.consumption.map((c) => c.qty_after);
  if (pts.length < 2) return <p className="text-sm text-muted">Not enough sales yet.</p>;
  const max = Math.max(item.target_level, ...pts, 1);
  const W = 400;
  const H = 64;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => H - (v / max) * H;
  const d = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H + 4}`} className="h-20 w-full" role="img" aria-label="Stock level after each sale">
      <line x1={0} x2={W} y1={y(item.reorder_point)} y2={y(item.reorder_point)} stroke="var(--warning)" strokeDasharray="4 4" strokeWidth={1} />
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Thresholds({ item }: { item: ItemDetail }) {
  const save = useWorldAction<{ reorder_point: number; target_level: number; consumption_qty: number }>("PATCH", `/items/${item.id}`);
  const [form, setForm] = useState({ reorder_point: item.reorder_point, target_level: item.target_level, consumption_qty: item.consumption_qty });
  const dirty = form.reorder_point !== item.reorder_point || form.target_level !== item.target_level || form.consumption_qty !== item.consumption_qty;
  return (
    <Block title="Thresholds">
      <div className="grid grid-cols-3 gap-2">
        <Field label="Reorder point">
          <Input type="number" min={0} value={form.reorder_point} onChange={(e) => setForm({ ...form, reorder_point: Number(e.target.value) })} />
        </Field>
        <Field label="Target level">
          <Input type="number" min={1} value={form.target_level} onChange={(e) => setForm({ ...form, target_level: Number(e.target.value) })} />
        </Field>
        <Field label="Sold per sale">
          <Input type="number" min={0} value={form.consumption_qty} onChange={(e) => setForm({ ...form, consumption_qty: Number(e.target.value) })} />
        </Field>
      </div>
      {save.error && <p className="mt-2 text-xs text-danger">{(save.error as Error).message}</p>}
      <Button className="mt-2" size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(form)}>
        Save thresholds
      </Button>
    </Block>
  );
}

function Adjust({ item }: { item: ItemDetail }) {
  const adjust = useWorldAction<{ delta: number; reason: string; note?: string }>("POST", `/items/${item.id}/adjust`);
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("count_correction");
  const [note, setNote] = useState("");
  const n = Number(delta);
  return (
    <Block title="Adjust stock">
      <div className="grid grid-cols-[100px_1fr] gap-2">
        <Field label="Change" hint="e.g. −5 or 20">
          <Input type="number" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="±0" />
        </Field>
        <Field label="Reason">
          <Select value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="count_correction">Stock count correction</option>
            <option value="damaged">Damaged / expired</option>
            <option value="returned">Customer return</option>
            <option value="received_outside">Received outside Nabira</option>
            <option value="other">Other</option>
          </Select>
        </Field>
      </div>
      <Field label="Note (optional)">
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      </Field>
      {adjust.error && <p className="mt-2 text-xs text-danger">{(adjust.error as Error).message}</p>}
      <Button
        className="mt-2"
        size="sm"
        disabled={!delta || !Number.isFinite(n) || n === 0}
        loading={adjust.isPending}
        onClick={() => adjust.mutate({ delta: n, reason, note: note || undefined }, { onSuccess: () => (setDelta(""), setNote("")) })}
      >
        Apply adjustment
      </Button>
    </Block>
  );
}

function ArchiveButton({ item, onDone }: { item: ItemDetail; onDone: () => void }) {
  const archive = useWorldAction<void>("DELETE", `/items/${item.id}`);
  return (
    <div className="border-t border-border pt-4">
      <Button
        variant="danger"
        size="sm"
        loading={archive.isPending}
        onClick={() => window.confirm(`Archive ${item.name}? It stops being monitored; its history is kept.`) && archive.mutate(undefined, { onSuccess: onDone })}
      >
        <Archive className="h-3.5 w-3.5" /> Archive item
      </Button>
      {archive.error && <p className="mt-2 text-xs text-danger">{(archive.error as Error).message}</p>}
    </div>
  );
}

const EMPTY = { sku: "", name: "", unit: "", category: "", quantity: "", reorder_point: "", target_level: "", unit_cost: "" };

function AddItemModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const add = useWorldAction<Record<string, unknown>>("POST", "/items");
  const [f, setF] = useState(EMPTY);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const ready = f.sku && f.name && f.unit && f.quantity !== "" && f.reorder_point !== "" && f.target_level && f.unit_cost;
  const close = () => {
    setF(EMPTY);
    add.reset();
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title="Add an item"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!ready}
            loading={add.isPending}
            onClick={() =>
              add.mutate(
                {
                  sku: f.sku,
                  name: f.name,
                  unit: f.unit,
                  category: f.category || undefined,
                  quantity: Number(f.quantity),
                  reorder_point: Number(f.reorder_point),
                  target_level: Number(f.target_level),
                  unit_cost: Number(f.unit_cost),
                },
                { onSuccess: close },
              )
            }
          >
            Add item
          </Button>
        </>
      }
    >
      <div className="space-y-3 p-5">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <Input value={f.name} onChange={set("name")} placeholder="Floor tile 30×30" />
          </Field>
          <Field label="SKU">
            <Input value={f.sku} onChange={set("sku")} placeholder="TILE-30" />
          </Field>
          <Field label="Unit">
            <Input value={f.unit} onChange={set("unit")} placeholder="boxes" />
          </Field>
          <Field label="Category (optional)">
            <Input value={f.category} onChange={set("category")} placeholder="Tiles" />
          </Field>
          <Field label="In stock now">
            <Input type="number" min={0} value={f.quantity} onChange={set("quantity")} />
          </Field>
          <Field label="Unit cost (GHS)" hint="Seeds the simulated suppliers' prices">
            <Input type="number" min={0} step="0.01" value={f.unit_cost} onChange={set("unit_cost")} />
          </Field>
          <Field label="Reorder point">
            <Input type="number" min={0} value={f.reorder_point} onChange={set("reorder_point")} />
          </Field>
          <Field label="Target level">
            <Input type="number" min={1} value={f.target_level} onChange={set("target_level")} />
          </Field>
        </div>
        <p className="text-xs text-muted">Three simulated suppliers will be able to quote for it, so the Procurement Agent can restock it.</p>
        {add.error && <ErrorBanner error={add.error} />}
      </div>
    </Modal>
  );
}
