"use client";

import { useState } from "react";
import { Star, Store } from "lucide-react";
import { cn } from "@/lib/cn";
import { useSuppliers } from "@/lib/hooks";
import { money, qty } from "@/lib/format";
import { Badge, Drawer, EmptyState, ErrorBanner, PageHeader, SimulatedBadge, SkeletonRows, table } from "@/components/ui";

export default function SuppliersPage() {
  const { data: suppliers, error, refetch } = useSuppliers();
  const [open, setOpen] = useState<string | null>(null);
  const sel = suppliers?.find((s) => s.id === open);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Suppliers"
        subtitle="Who the Procurement Agent can ask for quotes. These suppliers are simulated: each replies in its own style, and none is a real business."
      />
      <ErrorBanner error={error} onRetry={refetch} />
      <div className={table.wrap}>
        {!suppliers ? (
          <SkeletonRows />
        ) : suppliers.length === 0 ? (
          <EmptyState icon={<Store className="h-6 w-6" />} title="No suppliers" />
        ) : (
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>Supplier</th>
                <th className={table.th}>Location</th>
                <th className={table.th}>Products</th>
                <th className={cn(table.th, "text-right")}>Rating</th>
                <th className={table.th}>Status</th>
                <th className={cn(table.th, "text-right")}>Quotes</th>
                <th className={cn(table.th, "text-right")}>Ranked #1</th>
                <th className={cn(table.th, "text-right")}>Orders</th>
                <th className={cn(table.th, "text-right")}>Spend</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className={cn(table.tr, "cursor-pointer")} onClick={() => setOpen(s.id)}>
                  <td className={table.td}>
                    <div className="flex items-center gap-2 font-medium">
                      {s.name} {s.is_simulated && <SimulatedBadge />}
                    </div>
                    <div className="text-xs text-muted">{s.contact_email}</div>
                  </td>
                  <td className={cn(table.td, "text-muted")}>{s.location}</td>
                  <td className={table.td}>
                    <div className="flex max-w-xs flex-wrap gap-1">
                      {s.offers.map((o) => (
                        <Badge key={o.sku} className="font-mono">
                          {o.sku}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className={cn(table.td, table.num)}>
                    <span className="inline-flex items-center gap-1">
                      <Star className="h-3 w-3 fill-warning text-warning" /> {s.rating.toFixed(1)}
                    </span>
                  </td>
                  <td className={table.td}>
                    <Badge tone={s.status === "approved" ? "success" : s.status === "on_hold" ? "warning" : "danger"}>{s.status.replace("_", " ")}</Badge>
                  </td>
                  <td className={cn(table.td, table.num)}>{s.quotes}</td>
                  <td className={cn(table.td, table.num)}>{s.times_ranked_first}</td>
                  <td className={cn(table.td, table.num)}>{s.orders}</td>
                  <td className={cn(table.td, table.num, "font-medium")}>{s.spend ? money(s.spend) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Drawer open={!!sel} onClose={() => setOpen(null)} title={sel?.name ?? ""} subtitle={sel?.location}>
        {sel && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap gap-2">
              <SimulatedBadge />
              <Badge>Replies {sel.tone === "whatsapp" ? "WhatsApp-style" : sel.tone === "brief" ? "in short notes" : "formally"}</Badge>
              <Badge>{sel.terms}</Badge>
            </div>
            <dl className="grid grid-cols-[90px_1fr] gap-2">
              <dt className="text-muted">Email</dt>
              <dd>{sel.contact_email}</dd>
              <dt className="text-muted">Phone</dt>
              <dd>{sel.phone}</dd>
            </dl>
            <section>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Price list</h3>
              <div className={table.wrap}>
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className={table.th}>Item</th>
                      <th className={cn(table.th, "text-right")}>Price</th>
                      <th className={cn(table.th, "text-right")}>Stock</th>
                      <th className={cn(table.th, "text-right")}>Lead</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sel.offers.map((o) => (
                      <tr key={o.sku}>
                        <td className={table.td}>
                          {o.item_name ?? o.sku}
                          <div className="font-mono text-xs text-muted">{o.sku}</div>
                        </td>
                        <td className={cn(table.td, table.num)}>{money(o.unit_price, o.currency)}</td>
                        <td className={cn(table.td, table.num)}>{qty(o.available_qty)}</td>
                        <td className={cn(table.td, table.num)}>{o.lead_days} d</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">The agent never sees this list. It only sees what the supplier writes back to an RFQ, and has to read the prices from that.</p>
            </section>
          </div>
        )}
      </Drawer>
    </div>
  );
}
