"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Boxes, Gauge, ShieldCheck, ShoppingCart, Truck } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorld } from "@/components/world";
import { useIntegrations, useSummary, useWorldAction } from "@/lib/hooks";
import { money } from "@/lib/format";
import { Badge, Button, ErrorBanner, Field, Input, Modal, Select } from "@/components/ui";
import type { ApprovalMode, InventorySource, Strategy, WorldSettings } from "@/domain/types";

type Section = "source" | "approvals" | "procurement" | "receiving" | "simulation";

const SECTIONS: { id: Section; label: string; icon: typeof Boxes; hint: string }[] = [
  { id: "source", label: "Inventory source", icon: Boxes, hint: "Where items and stock come from" },
  { id: "approvals", label: "Approvals", icon: ShieldCheck, hint: "Human in the loop" },
  { id: "procurement", label: "Procurement", icon: ShoppingCart, hint: "Ranking and negotiation" },
  { id: "receiving", label: "Receiving", icon: Truck, hint: "Confirming deliveries" },
  { id: "simulation", label: "Simulation", icon: Gauge, hint: "Demand and speed" },
];

interface Draft {
  settings: WorldSettings;
  tickIntervalMs: number;
  simRunning: boolean;
}

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const world = useWorld();
  const { data: summary } = useSummary();
  const [section, setSection] = useState<Section>("source");
  // Edits start from the world's current settings; the dialog is mounted fresh each time it opens.
  const [edits, setEdits] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base: Draft | null = summary ? { settings: structuredClone(summary.settings), tickIntervalMs: summary.tick_interval_ms, simRunning: summary.sim_running } : null;
  const draft = edits ?? base;
  const setDraft = (fn: (d: Draft | null) => Draft | null) => setEdits((prev) => fn(prev ?? base));
  const save = useWorldAction<{ settings: Partial<WorldSettings>; tick_interval_ms: number }>("PATCH", "");
  const sim = useWorldAction<{ action: string }>("POST", "/simulator");
  const readOnly = !world.isSandbox;

  if (!open) return null;
  const s = draft?.settings;
  const set = (patch: Partial<WorldSettings>) => setDraft((d) => (d ? { ...d, settings: { ...d.settings, ...patch } } : d));

  const weightSum = s ? Math.round((s.weights.price + s.weights.delivery + s.weights.availability) * 100) : 100;

  async function onSave() {
    if (!draft || !summary) return;
    setError(null);
    if (weightSum !== 100) {
      setSection("procurement");
      setError("Scoring weights must add up to 100%.");
      return;
    }
    try {
      const { currency: _c, ...rest } = draft.settings;
      void _c;
      await save.mutateAsync({ settings: rest, tick_interval_ms: draft.tickIntervalMs });
      if (draft.simRunning !== summary.sim_running) await sim.mutateAsync({ action: draft.simRunning ? "start" : "pause" });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Settings"
      className="max-w-3xl"
      footer={
        readOnly ? (
          <>
            <span className="mr-auto self-center text-xs text-muted">The live showcase runs on its own; its settings are read-only.</span>
            <Button onClick={onClose}>Close</Button>
            <Button variant="primary" onClick={() => world.openSandbox().then(onClose)} loading={world.busy}>
              Open my sandbox
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={onSave} loading={save.isPending || sim.isPending}>
              Save changes
            </Button>
          </>
        )
      }
    >
      <div className="flex min-h-[440px] flex-col md:flex-row">
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-border p-2 md:w-52 md:flex-col md:border-b-0 md:border-r">
          {SECTIONS.map(({ id, label, icon: Icon, hint }) => (
            <button
              key={id}
              onClick={() => setSection(id)}
              className={cn(
                "flex shrink-0 items-start gap-2.5 rounded-md px-2.5 py-2 text-left",
                section === id ? "bg-hover" : "hover:bg-hover",
              )}
            >
              <Icon className={cn("mt-0.5 h-4 w-4", section === id ? "text-accent" : "text-muted")} />
              <span>
                <span className="block text-sm font-medium">{label}</span>
                <span className="hidden text-xs text-muted md:block">{hint}</span>
              </span>
            </button>
          ))}
        </nav>

        <div className="min-w-0 flex-1 space-y-5 p-5">
          {error && <ErrorBanner error={new Error(error)} />}
          {!s || !draft ? (
            <div className="text-sm text-muted">Loading…</div>
          ) : (
            <fieldset disabled={readOnly} className="space-y-5">
              {section === "source" && <SourceSection value={s.inventorySource} onChange={(v) => set({ inventorySource: v })} />}
              {section === "approvals" && <ApprovalSection s={s} set={set} />}
              {section === "procurement" && <ProcurementSection s={s} set={set} weightSum={weightSum} />}
              {section === "receiving" && (
                <Choice
                  title="Who confirms deliveries?"
                  options={[
                    { value: "manual", label: "A person confirms each delivery", description: "Stock only goes up after someone clicks Confirm receipt on the purchase order." },
                    { value: "auto", label: "Simulated receiving clerk", description: "Confirms automatically once the supplier's lead time has passed. Used by the live showcase." },
                  ]}
                  value={s.autoReceive ? "auto" : "manual"}
                  onChange={(v) => set({ autoReceive: v === "auto" })}
                />
              )}
              {section === "simulation" && <SimulationSection draft={draft} setDraft={setDraft} set={set} />}
            </fieldset>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- sections

function SourceSection({ value, onChange }: { value: InventorySource; onChange: (v: InventorySource) => void }) {
  const { data } = useIntegrations();
  const conn = (p: string) => data?.integrations.find((i) => i.provider === p);
  const zoho = conn("zoho_inventory");
  const csv = conn("csv");
  return (
    <>
      <Choice
        title="Default inventory"
        description="The agents watch and restock the items from this source. Switching needs no replenishment runs in progress."
        value={value}
        onChange={(v) => onChange(v as InventorySource)}
        options={[
          { value: "internal", label: "Nabira inventory (internal)", description: "Nabira's own item records. Add items, adjust stock and receive goods right here.", badge: <Badge tone="success">Default</Badge> },
          {
            value: "zoho_inventory",
            label: "Zoho Inventory",
            description: "Items and stock synced from a connected Zoho organization. Approved purchases become draft POs in Zoho.",
            badge: zoho?.status === "connected" ? <Badge tone="info">{zoho.items} items</Badge> : <Badge>Not connected</Badge>,
            disabled: zoho?.status !== "connected",
          },
          {
            value: "csv",
            label: "CSV import",
            description: "Your own item list, uploaded on the Integrations page.",
            badge: csv?.status === "connected" ? <Badge tone="info">{csv.items} items</Badge> : <Badge>Not imported</Badge>,
            disabled: csv?.status !== "connected",
          },
        ]}
      />
      <p className="text-xs text-muted">
        Connect systems on the{" "}
        <Link href="/integrations" className="text-accent hover:underline">
          Integrations
        </Link>{" "}
        page first; then they can be chosen here.
      </p>
    </>
  );
}

function ApprovalSection({ s, set }: { s: WorldSettings; set: (p: Partial<WorldSettings>) => void }) {
  return (
    <>
      <Choice
        title="Human in the loop"
        description="Decides who approves each purchase before an order is placed."
        value={s.approvalMode}
        onChange={(v) => set({ approvalMode: v as ApprovalMode })}
        options={[
          { value: "human", label: "Always ask a person", description: "Every purchase waits in the Approvals inbox." },
          { value: "threshold", label: "Ask above a threshold", description: "Purchases up to the limit are approved by policy; larger ones go to a person." },
          { value: "autonomous", label: "Fully autonomous", description: "The agents approve their own purchases, within the budget limits below." },
        ]}
      />
      {s.approvalMode === "threshold" && (
        <Field label={`Auto-approve up to (${s.currency})`} hint="Purchases at or below this total don't need a person.">
          <Input type="number" min={0} step={100} value={s.autoApproveLimit} onChange={(e) => set({ autoApproveLimit: Number(e.target.value) })} />
        </Field>
      )}
      {s.approvalMode === "autonomous" && (
        <Field label={`Largest single purchase (${s.currency})`} hint="Anything bigger still goes to a person. 0 = no limit.">
          <Input type="number" min={0} step={100} value={s.autonomousMaxPurchase} onChange={(e) => set({ autonomousMaxPurchase: Number(e.target.value) })} />
        </Field>
      )}
      {s.approvalMode !== "human" && (
        <>
          <Field
            label={`Daily spend cap (${s.currency})`}
            hint={s.dailySpendCap > 0 ? `Automatic approvals stop once today's orders would pass ${money(s.dailySpendCap, s.currency)}.` : "0 = no daily cap."}
          >
            <Input type="number" min={0} step={500} value={s.dailySpendCap} onChange={(e) => set({ dailySpendCap: Number(e.target.value) })} />
          </Field>
          <Field label="Pause before auto-approving (seconds)" hint="Gives a person time to see the decision before it is made.">
            <Input type="number" min={0} max={120} value={s.autoApproveDelaySeconds} onChange={(e) => set({ autoApproveDelaySeconds: Number(e.target.value) })} />
          </Field>
        </>
      )}
      <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-muted">Purchases from suppliers on hold always need a person, in every mode.</p>
    </>
  );
}

function ProcurementSection({ s, set, weightSum }: { s: WorldSettings; set: (p: Partial<WorldSettings>) => void; weightSum: number }) {
  const w = s.weights;
  const pct = (n: number) => Math.round(n * 100);
  const setW = (k: keyof typeof w, v: number) => set({ weights: { ...w, [k]: v / 100 } });
  return (
    <>
      <Field label="Ranking strategy for new runs">
        <Select value={s.strategy} onChange={(e) => set({ strategy: e.target.value as Strategy })}>
          <option value="best_value">Best overall value (weighted)</option>
          <option value="lowest_price">Lowest price</option>
          <option value="fastest_delivery">Fastest delivery</option>
        </Select>
      </Field>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium">Best-value weights</span>
          <span className={cn("text-xs", weightSum === 100 ? "text-muted" : "font-medium text-danger")}>Total {weightSum}%</span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Price %">
            <Input type="number" min={0} max={100} value={pct(w.price)} onChange={(e) => setW("price", Number(e.target.value))} />
          </Field>
          <Field label="Delivery %">
            <Input type="number" min={0} max={100} value={pct(w.delivery)} onChange={(e) => setW("delivery", Number(e.target.value))} />
          </Field>
          <Field label="Availability %">
            <Input type="number" min={0} max={100} value={pct(w.availability)} onChange={(e) => setW("availability", Number(e.target.value))} />
          </Field>
        </div>
      </div>
      <Toggle
        label="Negotiate once"
        description="If the best-ranked supplier isn't the cheapest, the Procurement Agent asks it to improve its price, citing the competing offer."
        checked={s.negotiationEnabled}
        onChange={(v) => set({ negotiationEnabled: v })}
      />
    </>
  );
}

function SimulationSection({ draft, setDraft, set }: { draft: Draft; setDraft: (fn: (d: Draft | null) => Draft | null) => void; set: (p: Partial<WorldSettings>) => void }) {
  const s = draft.settings;
  const reset = useWorldAction<{ action: string }>("POST", "/simulator");
  return (
    <>
      <Toggle
        label="Simulated customer demand"
        description="The Consumption Simulator sells stock on a fixed rotation so the agents have something to react to."
        checked={draft.simRunning}
        onChange={(v) => setDraft((d) => (d ? { ...d, simRunning: v } : d))}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Seconds between sales" hint="How often the world moves forward.">
          <Input type="number" min={1} max={60} value={draft.tickIntervalMs / 1000} onChange={(e) => setDraft((d) => (d ? { ...d, tickIntervalMs: Number(e.target.value) * 1000 } : d))} />
        </Field>
        <Field label="Seconds per supplier day" hint="A 3-day delivery takes 3 × this.">
          <Input type="number" min={1} max={600} value={s.simDaySeconds} onChange={(e) => set({ simDaySeconds: Number(e.target.value) })} />
        </Field>
        <Field label="Pause between workflow steps (ms)" hint="Slower is easier to follow on the canvas.">
          <Input type="number" min={0} max={30000} step={250} value={s.stepDelayMs} onChange={(e) => set({ stepDelayMs: Number(e.target.value) })} />
        </Field>
        <Field label="Re-raise cooldown (seconds)" hint="Wait after a rejected or failed run before trying the item again.">
          <Input type="number" min={0} max={86400} value={s.reraiseCooldownSeconds} onChange={(e) => set({ reraiseCooldownSeconds: Number(e.target.value) })} />
        </Field>
      </div>
      <div className="flex items-center justify-between rounded-md border border-danger/30 px-3 py-2.5">
        <div>
          <div className="text-sm font-medium">Reset sandbox data</div>
          <div className="text-xs text-muted">Restores the demo items and suppliers and deletes runs and orders. Settings are kept.</div>
        </div>
        <Button
          variant="danger"
          size="sm"
          loading={reset.isPending}
          onClick={() => {
            if (window.confirm("Reset this sandbox? Runs, orders and your items are deleted.")) reset.mutate({ action: "reset" });
          }}
        >
          Reset
        </Button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- controls

function Choice({
  title,
  description,
  value,
  onChange,
  options,
}: {
  title: string;
  description?: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string; description: string; badge?: ReactNode; disabled?: boolean }[];
}) {
  return (
    <div>
      <div className="text-sm font-semibold">{title}</div>
      {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      <div className="mt-3 space-y-2" role="radiogroup">
        {options.map((o) => {
          const selected = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={o.disabled}
              onClick={() => onChange(o.value)}
              className={cn(
                "flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                selected ? "border-accent bg-accent-soft/50" : "border-border hover:bg-hover",
              )}
            >
              <span className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2", selected ? "border-accent" : "border-border")}>
                {selected && <span className="h-2 w-2 rounded-full bg-accent" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">
                  {o.label} {o.badge}
                </span>
                <span className="mt-0.5 block text-xs text-muted">{o.description}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Toggle({ label, description, checked, onChange }: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <div className="text-sm font-medium">{label}</div>
        {description && <div className="mt-0.5 text-xs text-muted">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-accent" : "bg-border")}
      >
        <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked ? "translate-x-4" : "translate-x-0.5")} />
      </button>
    </div>
  );
}
