"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Database, Download, FileSpreadsheet, Plug, Upload } from "lucide-react";
import { useWorld } from "@/components/world";
import { useIntegrations, type IntegrationStatus } from "@/lib/hooks";
import { ago } from "@/lib/format";
import { w } from "@/lib/api";
import { CSV_TEMPLATE } from "@/domain/csv";
import { Badge, Button, ErrorBanner, Modal, PageHeader } from "@/components/ui";

const COMING = [
  { name: "ERPNext", note: "Open-source ERP · Frappe REST API" },
  { name: "Odoo", note: "Inventory & Purchase apps · JSON-RPC" },
  { name: "QuickBooks Online", note: "Items and purchase orders" },
  { name: "Microsoft Dynamics 365 Business Central", note: "Items, vendors, purchase orders" },
  { name: "SAP Business One", note: "Service Layer API" },
  { name: "Sage", note: "Stock and purchase orders" },
  { name: "NetSuite", note: "SuiteTalk REST" },
];

export default function IntegrationsPage() {
  const world = useWorld();
  const { data } = useIntegrations();
  const [csvOpen, setCsvOpen] = useState(false);
  const active = data?.active_source ?? "internal";
  const get = (p: IntegrationStatus["provider"]) => data?.integrations.find((i) => i.provider === p);
  const zoho = get("zoho_inventory");
  const csv = get("csv");

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Integrations"
        subtitle="Nabira works with or without your existing system. Connect one to read its items and send it approved purchase orders, or keep using the built-in inventory."
      />

      <h2 className="mb-2 text-sm font-semibold">Inventory source</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <Tile
          icon={<Database className="h-5 w-5" />}
          name="Nabira inventory"
          badge={active === "internal" ? <Badge tone="success">Active · default</Badge> : <Badge>Available</Badge>}
          description="Built in. Items, stock adjustments and goods receipts live in Nabira. Nothing to connect."
          footer={
            <span className="flex items-center gap-1 text-xs text-success">
              <CheckCircle2 className="h-3.5 w-3.5" /> Always available · {get("internal")?.items ?? 0} items
            </span>
          }
        />
        <Tile
          icon={<span className="text-sm font-bold">Z</span>}
          name="Zoho Inventory"
          badge={active === "zoho_inventory" ? <Badge tone="success">Active</Badge> : zoho?.status === "connected" ? <Badge tone="info">Connected</Badge> : <Badge>Not connected</Badge>}
          description="Syncs items and vendors from a Zoho organization. Approved purchases become draft purchase orders in Zoho. Nabira never changes Zoho stock."
          footer={
            zoho?.status === "connected" ? (
              <span className="text-xs text-muted">
                {zoho.org_name} · {zoho.items} items · synced {ago(zoho.last_synced_at)}
              </span>
            ) : (
              <Button size="sm" disabled title="The workspace owner connects Zoho with OAuth">
                <Plug className="h-3.5 w-3.5" /> Connect (owner only)
              </Button>
            )
          }
        />
        <Tile
          icon={<FileSpreadsheet className="h-5 w-5" />}
          name="CSV import"
          badge={active === "csv" ? <Badge tone="success">Active</Badge> : csv?.status === "connected" ? <Badge tone="info">Imported</Badge> : <Badge>Sandbox</Badge>}
          description="Upload your own item list (SKU, name, quantity, reorder point, target, unit cost) and watch the agents restock it."
          footer={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant={csv?.status === "connected" ? "secondary" : "primary"} onClick={() => (world.isSandbox ? setCsvOpen(true) : world.openSandbox())}>
                <Upload className="h-3.5 w-3.5" /> {csv?.status === "connected" ? "Re-import" : world.isSandbox ? "Upload CSV" : "Upload in my sandbox"}
              </Button>
              {csv?.status === "connected" && (
                <span className="text-xs text-muted">
                  {csv.items} items from {csv.file} · {ago(csv.last_synced_at)}
                </span>
              )}
            </div>
          }
        />
      </div>
      <p className="mt-2 text-xs text-muted">Choose the active source in Settings → Inventory source. Only connected sources can be chosen.</p>

      <h2 className="mb-2 mt-8 text-sm font-semibold">Coming soon</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {COMING.map((c) => (
          <div key={c.name} className="flex items-start gap-3 rounded-lg border border-dashed border-border bg-surface px-4 py-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-hover text-xs font-bold text-muted">{c.name[0]}</span>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{c.name}</div>
              <div className="text-xs text-muted">{c.note}</div>
            </div>
            <Badge className="ml-auto">Planned</Badge>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">Each would be a new connector module that writes items and vendors into Nabira&apos;s shared item and supplier tables, as the CSV and Zoho connectors do. The agents don&apos;t change.</p>

      {csvOpen && <CsvImportModal onClose={() => setCsvOpen(false)} />}
    </div>
  );
}

interface ImportResult {
  imported: number;
  updated: number;
  archived: number;
  offers_created: number;
  unsourceable: string[];
  activated: boolean;
  not_activated_reason: string | null;
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
}

function CsvImportModal({ onClose }: { onClose: () => void }) {
  const { worldId } = useWorld();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [activate, setActivate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [rejected, setRejected] = useState<{ line: number; message: string }[]>([]);
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`;

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setRejected([]);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("activate", String(activate));
      const res = await fetch(w(worldId, "/integrations/csv"), { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? `Upload failed (${res.status})`);
        setRejected(json?.errors ?? []);
        return;
      }
      setResult(json);
      qc.invalidateQueries({ queryKey: ["world", worldId] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Import items from a CSV"
      className="max-w-lg"
      footer={
        result ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={!file} loading={busy} onClick={upload}>
              Import
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4 p-5 text-sm">
        {!result ? (
          <>
            <p className="text-muted">
              Required columns: <code>sku</code>, <code>name</code>, <code>quantity</code>. Recommended: <code>reorder_point</code>, <code>target_level</code>, <code>unit_cost</code> (so
              simulated suppliers can quote it), <code>unit</code>, <code>category</code>. Up to 500 rows, 1 MB.
            </p>
            <a href={template} download="nabira-items-template.csv" className="inline-flex items-center gap-1.5 text-accent hover:underline">
              <Download className="h-3.5 w-3.5" /> Download the template
            </a>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center gap-1 rounded-lg border-2 border-dashed border-border px-4 py-6 text-center hover:bg-hover"
            >
              <FileSpreadsheet className="h-6 w-6 text-muted" />
              <span className="font-medium">{file ? file.name : "Choose a .csv file"}</span>
              <span className="text-xs text-muted">{file ? `${(file.size / 1024).toFixed(1)} KB` : "Comma or semicolon separated"}</span>
            </button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={activate} onChange={(e) => setActivate(e.target.checked)} className="accent-[var(--accent)]" />
              Make it the active inventory right away
            </label>
            {error && <ErrorBanner error={new Error(error)} />}
            {rejected.length > 0 && <IssueList title="Problems" issues={rejected} tone="danger" />}
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 font-medium text-success">
              <CheckCircle2 className="h-5 w-5" /> {result.imported} new, {result.updated} updated
              {result.archived ? `, ${result.archived} archived` : ""}
            </div>
            <ul className="list-disc space-y-1 pl-5 text-muted">
              <li>{result.offers_created} simulated supplier offers created for SKUs no supplier sold yet.</li>
              {result.activated ? <li>The CSV is now the active inventory. The agents are watching it.</li> : <li>{result.not_activated_reason ?? "Choose it in Settings → Inventory source."}</li>}
              {result.unsourceable.length > 0 && <li>No supplier can quote {result.unsourceable.join(", ")}: add a unit_cost and re-import.</li>}
            </ul>
            {result.errors.length > 0 && <IssueList title="Skipped rows" issues={result.errors} tone="danger" />}
            {result.warnings.length > 0 && <IssueList title="Notes" issues={result.warnings} tone="warning" />}
          </>
        )}
      </div>
    </Modal>
  );
}

function IssueList({ title, issues, tone }: { title: string; issues: { line: number; message: string }[]; tone: "danger" | "warning" }) {
  return (
    <div>
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{title}</div>
      <ul className={`max-h-40 space-y-0.5 overflow-y-auto rounded-md bg-surface-muted p-2 text-xs ${tone === "danger" ? "text-danger" : "text-warning"}`}>
        {issues.map((i, k) => (
          <li key={k}>
            {i.line > 0 && <span className="text-muted">Line {i.line}: </span>}
            {i.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tile({ icon, name, badge, description, footer }: { icon: React.ReactNode; name: string; badge: React.ReactNode; description: string; footer: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-md bg-accent-soft text-accent">{icon}</span>
        <div className="min-w-0 flex-1 font-semibold">{name}</div>
        {badge}
      </div>
      <p className="mt-3 flex-1 text-sm text-muted">{description}</p>
      <div className="mt-4">{footer}</div>
    </div>
  );
}
