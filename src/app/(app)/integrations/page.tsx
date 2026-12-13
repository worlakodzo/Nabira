"use client";

import { CheckCircle2, Database, FileSpreadsheet, Plug } from "lucide-react";
import { useSummary } from "@/lib/hooks";
import { Badge, Button, PageHeader } from "@/components/ui";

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
  const { data: summary } = useSummary();
  const source = summary?.settings.inventorySource ?? "internal";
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
          badge={source === "internal" ? <Badge tone="success">Active · default</Badge> : <Badge>Available</Badge>}
          description="Built in. Items, stock adjustments and goods receipts live in Nabira. Nothing to connect."
          footer={<span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" /> Always available</span>}
        />
        <Tile
          icon={<span className="text-sm font-bold">Z</span>}
          name="Zoho Inventory"
          badge={source === "zoho_inventory" ? <Badge tone="success">Active</Badge> : <Badge>Not connected</Badge>}
          description="Syncs items and vendors from your Zoho organization. Approved purchases become draft purchase orders in Zoho. Nabira never changes Zoho stock."
          footer={
            <Button size="sm" disabled title="The workspace owner connects Zoho (OAuth). Arrives in Phase 4.">
              <Plug className="h-3.5 w-3.5" /> Connect (owner only)
            </Button>
          }
        />
        <Tile
          icon={<FileSpreadsheet className="h-5 w-5" />}
          name="CSV import"
          badge={<Badge>Coming soon</Badge>}
          description="Upload your own item list (SKU, name, quantity, reorder point, target) into your sandbox and watch the agents react."
          footer={<Button size="sm" disabled>Upload CSV</Button>}
        />
      </div>
      <p className="mt-2 text-xs text-muted">Choose the active source in Settings → Inventory source. Only connected systems can be chosen.</p>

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
      <p className="mt-3 text-xs text-muted">Each one is a single connector behind the same interface (items, vendors, draft purchase order). The agents don&apos;t change.</p>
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
