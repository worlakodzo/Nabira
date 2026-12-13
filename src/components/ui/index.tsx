"use client";

import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { CircleCheck, CircleDashed, CircleX, Clock, LoaderCircle, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/cn";

// ---------------------------------------------------------------- buttons

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  variant = "secondary",
  size = "md",
  className,
  loading,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md"; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-sm",
        variant === "primary" && "bg-accent text-white hover:brightness-110",
        variant === "secondary" && "border border-border bg-surface text-text hover:bg-hover",
        variant === "ghost" && "text-muted hover:bg-hover hover:text-text",
        variant === "danger" && "border border-danger/40 bg-surface text-danger hover:bg-danger/10",
        className,
      )}
    >
      {loading && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- badges

type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info" | "dark";

export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4",
        tone === "neutral" && "bg-hover text-muted",
        tone === "accent" && "bg-accent-soft text-accent",
        tone === "success" && "bg-success/12 text-success",
        tone === "warning" && "bg-warning/12 text-warning",
        tone === "danger" && "bg-danger/12 text-danger",
        tone === "info" && "bg-info/12 text-info",
        tone === "dark" && "bg-text text-bg",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function SimulatedBadge() {
  return (
    <Badge tone="neutral" title="Fictional demo data — no real business was contacted">
      Simulated
    </Badge>
  );
}

export function SourceBadge({ source }: { source: string }) {
  if (source === "zoho") return <Badge tone="info">Live · Zoho</Badge>;
  if (source === "csv") return <Badge tone="neutral">CSV</Badge>;
  return <Badge tone="neutral">Internal</Badge>;
}

export function StockBadge({ status }: { status: string }) {
  const map: Record<string, [Tone, string]> = {
    healthy: ["success", "Healthy"],
    low: ["warning", "Low stock"],
    out: ["danger", "Out of stock"],
    replenishing: ["accent", "Replenishing"],
  };
  const [tone, label] = map[status] ?? ["neutral", status];
  return <Badge tone={tone}>{label}</Badge>;
}

// ---------------------------------------------------------------- status icon (GitHub Actions style)

export type NodeStatus = "idle" | "queued" | "running" | "waiting" | "done" | "failed";

export function StatusIcon({ status, className }: { status: NodeStatus; className?: string }) {
  const c = cn("h-4 w-4 shrink-0", className);
  switch (status) {
    case "done":
      return <CircleCheck className={cn(c, "text-success")} aria-label="done" />;
    case "failed":
      return <CircleX className={cn(c, "text-danger")} aria-label="failed" />;
    case "running":
      return (
        <span className={cn(c, "relative inline-flex items-center justify-center")} aria-label="running">
          <span className="absolute inset-0 rounded-full border-2 border-running/30" />
          <span className="animate-spin-slow absolute inset-0 rounded-full border-2 border-transparent border-t-running" />
          <span className="h-1.5 w-1.5 rounded-full bg-running" />
        </span>
      );
    case "waiting":
      return <Clock className={cn(c, "animate-pulse text-warning")} aria-label="waiting" />;
    case "queued":
      return <CircleDashed className={cn(c, "text-muted")} aria-label="queued" />;
    default:
      return <span className={cn(c, "inline-block rounded-full border-2 border-border")} aria-label="idle" />;
  }
}

export function runStatusOf(state: string, status: string): NodeStatus {
  if (status === "completed") return "done";
  if (status === "failed" || status === "rejected" || status === "cancelled") return "failed";
  if (state === "awaiting_approval" || state === "awaiting_goods_receipt") return "waiting";
  return "running";
}

// ---------------------------------------------------------------- layout bits

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, className, title, actions }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cn("rounded-lg border border-border bg-surface", className)}>
      {title && (
        <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2.5">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded bg-hover", className)} />;
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-7 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 text-muted">{icon}</div>}
      <div className="text-sm font-medium">{title}</div>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="flex-1">{(error as Error).message ?? String(error)}</div>
      {onRetry && (
        <button className="text-xs font-medium underline" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- tables (Metal style)

export const table = {
  wrap: "overflow-x-auto rounded-lg border border-border bg-surface",
  table: "w-full min-w-[640px] border-collapse text-sm",
  th: "h-9 border-b border-border bg-surface-muted px-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted",
  td: "h-11 border-b border-border px-3 align-middle",
  tr: "transition-colors hover:bg-hover",
  num: "text-right tabular-nums",
};

// ---------------------------------------------------------------- overlays

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
}

export function Drawer({ open, onClose, title, subtitle, children, width = "max-w-lg" }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; width?: string }) {
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/25" onClick={onClose} />
      <aside className={cn("relative flex h-full w-full flex-col border-l border-border bg-surface shadow-xl", width)}>
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{title}</h2>
            {subtitle && <div className="mt-0.5 text-sm text-muted">{subtitle}</div>}
          </div>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-hover hover:text-text" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, className }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) {
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className={cn("relative flex max-h-[90vh] w-full max-w-md flex-col rounded-xl border border-border bg-surface shadow-2xl", className)}>
        <header className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-hover hover:text-text" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- form fields

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-text">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-danger">{error}</span> : hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

const inputCls =
  "h-8 w-full rounded-md border border-border bg-surface px-2.5 text-sm text-text placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:bg-surface-muted disabled:text-muted";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputCls, props.className)} />;
}

export function Select({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cn(inputCls, "pr-7", props.className)}>
      {children}
    </select>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="mb-4 flex gap-1 border-b border-border">
      {tabs.map((t) => (
        <button
          key={t.value}
          onClick={() => onChange(t.value)}
          className={cn(
            "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
            value === t.value ? "border-accent text-text" : "border-transparent text-muted hover:text-text",
          )}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && <Badge tone={value === t.value ? "dark" : "neutral"}>{t.count}</Badge>}
        </button>
      ))}
    </div>
  );
}

/** The 8-segment workflow bar (GitHub deploy-bar style). */
export function PipelineBar({ index, status, total = 8, className }: { index: number; status: NodeStatus; total?: number; className?: string }) {
  return (
    <div className={cn("flex gap-0.5", className)}>
      {Array.from({ length: total }, (_, i) => {
        const done = status === "done" || i < index;
        const current = i === index && status !== "done";
        return (
          <span
            key={i}
            className={cn(
              "h-1.5 flex-1 rounded-sm",
              done && "bg-success",
              current && status === "failed" && "bg-danger",
              current && status === "waiting" && "bg-warning",
              current && status === "running" && "progress-running bg-info",
              !done && !current && "bg-border",
            )}
          />
        );
      })}
    </div>
  );
}
