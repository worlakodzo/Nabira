"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Bot, Boxes, FlaskConical, Menu, Plug, Radio, RotateCcw, Settings, ShoppingCart, Store, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorld } from "@/components/world";
import { useSummary, useTicker } from "@/lib/hooks";
import { money } from "@/lib/format";
import { Badge, Button } from "@/components/ui";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { ThemeSwitch } from "./ThemeSwitch";

const NAV = [
  { href: "/", label: "Live", icon: Radio },
  { href: "/agents", label: "Agents", icon: Bot },
  { href: "/inventory", label: "Inventory", icon: Boxes },
  { href: "/purchasing", label: "Purchasing", icon: ShoppingCart, badge: "approvals" as const },
  { href: "/suppliers", label: "Suppliers", icon: Store },
  { href: "/integrations", label: "Integrations", icon: Plug },
];

export function Shell({ children }: { children: ReactNode }) {
  useTicker();
  const world = useWorld();
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="flex min-h-screen">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} onSettings={() => setSettingsOpen(true)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setMenuOpen(true)} onSettings={() => setSettingsOpen(true)} />
        <main className="min-w-0 flex-1 px-4 py-5 md:px-6">{children}</main>
      </div>
      {settingsOpen && <SettingsDialog key={world.worldId} open onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

function Sidebar({ open, onClose, onSettings }: { open: boolean; onClose: () => void; onSettings: () => void }) {
  const pathname = usePathname();
  const { data: summary } = useSummary();
  const world = useWorld();

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2" onClick={onClose}>
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-text text-sm font-bold text-bg">N</span>
          <span className="text-[15px] font-semibold tracking-tight">Nabira</span>
        </Link>
        <button className="rounded p-1 text-muted hover:bg-hover md:hidden" onClick={onClose} aria-label="Close menu">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-3 pb-2 pt-1 text-[11px] font-medium uppercase tracking-wide text-muted">Workspace</div>
      <ul className="space-y-0.5 px-2">
        {NAV.map(({ href, label, icon: Icon, badge }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          const count = badge === "approvals" ? summary?.counts.pending_approvals : undefined;
          return (
            <li key={href}>
              <Link
                href={href}
                onClick={onClose}
                className={cn(
                  "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
                  active ? "bg-hover font-medium text-text" : "text-muted hover:bg-hover hover:text-text",
                )}
              >
                <Icon className="h-4 w-4" />
                <span className="flex-1">{label}</span>
                {!!count && <Badge tone="dark">{count}</Badge>}
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="mt-auto space-y-2 p-3">
        {world.isSandbox ? (
          <div className="rounded-lg border border-border bg-surface p-3 text-xs">
            <div className="flex items-center gap-1.5 font-medium text-text">
              <FlaskConical className="h-3.5 w-3.5 text-accent" /> Your sandbox
            </div>
            <p className="mt-1 text-muted">You approve purchases and confirm deliveries here. It&apos;s private to this browser for 24 hours.</p>
            <button className="mt-2 inline-flex items-center gap-1 text-accent hover:underline" onClick={() => world.newSandbox()} disabled={world.busy}>
              <RotateCcw className="h-3 w-3" /> Start a fresh sandbox
            </button>
          </div>
        ) : (
          <button
            onClick={() => world.openSandbox()}
            disabled={world.busy}
            className="w-full rounded-lg bg-accent px-3 py-2.5 text-left text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-60"
          >
            Run your own →
            <span className="mt-0.5 block text-xs font-normal text-white/80">A private copy where you are the approver</span>
          </button>
        )}
        <div className="flex items-center">
          <button
            onClick={onSettings}
            className="flex h-8 flex-1 items-center gap-2.5 rounded-md px-2.5 text-sm text-muted hover:bg-hover hover:text-text"
          >
            <Settings className="h-4 w-4" /> Settings
          </button>
          <Link href="/owner" onClick={onClose} className="rounded-md px-2 py-1 text-[11px] text-muted hover:bg-hover hover:text-text" title="Workspace owner sign-in">
            Owner
          </Link>
        </div>
      </div>
    </nav>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-border bg-surface-muted md:block">{nav}</aside>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={onClose} />
          <aside className="relative h-full w-64 border-r border-border bg-surface-muted">{nav}</aside>
        </div>
      )}
    </>
  );
}

function TopBar({ onMenu, onSettings }: { onMenu: () => void; onSettings: () => void }) {
  const world = useWorld();
  const { data: summary } = useSummary();
  const s = summary?.settings;
  const policy = !s
    ? null
    : s.approvalMode === "human"
      ? "You approve every purchase"
      : s.approvalMode === "threshold"
        ? `Auto-approves up to ${money(s.autoApproveLimit, s.currency)}`
        : "Fully autonomous";

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-bg/90 px-4 backdrop-blur md:px-6">
      <button className="rounded p-1 text-muted hover:bg-hover md:hidden" onClick={onMenu} aria-label="Open menu">
        <Menu className="h-5 w-5" />
      </button>

      <div className="flex items-center rounded-lg border border-border bg-surface p-0.5 text-sm" role="tablist" aria-label="World">
        <button
          role="tab"
          aria-selected={!world.isSandbox}
          onClick={world.showShowcase}
          className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1", !world.isSandbox ? "bg-hover font-medium" : "text-muted hover:text-text")}
        >
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
          </span>
          Live showcase
        </button>
        <button
          role="tab"
          aria-selected={world.isSandbox}
          onClick={() => world.openSandbox()}
          disabled={world.busy}
          className={cn("rounded-md px-2.5 py-1", world.isSandbox ? "bg-hover font-medium" : "text-muted hover:text-text")}
        >
          {world.busy ? "Creating…" : "My sandbox"}
        </button>
      </div>

      {world.error ? (
        <div className="min-w-0 truncate text-sm text-danger" role="alert">
          {world.error}
        </div>
      ) : (
        <div className="hidden min-w-0 truncate text-sm text-muted lg:block">{summary?.name}</div>
      )}

      <div className="ml-auto flex items-center gap-2">
        {policy && (
          <button onClick={onSettings} className="hidden sm:block" title="Approval policy — change in Settings">
            <Badge tone={s?.approvalMode === "human" ? "warning" : "accent"}>{policy}</Badge>
          </button>
        )}
        <Badge tone="neutral" title="Demo business, suppliers and quotes are fictional">
          Demo data
        </Badge>
        <ThemeSwitch />
        <Button variant="ghost" size="sm" onClick={onSettings} aria-label="Settings">
          <Settings className="h-4 w-4" />
        </Button>
      </div>
    </header>
  );
}
