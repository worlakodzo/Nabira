"use client";

// A first-visit explainer for the Live page. Dismissal is a per-browser convenience
// (localStorage, safely wrapped); the page works the same without it.

import { useState, useSyncExternalStore } from "react";
import { Bot, Handshake, HelpCircle, ShieldCheck, ShoppingBag, X } from "lucide-react";
import { useWorld } from "@/components/world";

const KEY = "nabira.howItWorks.dismissed";
const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
const write = (v: boolean) => {
  try {
    if (v) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach((f) => f());
};

const STEPS = [
  { icon: ShoppingBag, title: "Customers buy", body: "A simulator sells stock from a demo building-materials shop in Kumasi, every few seconds." },
  { icon: Bot, title: "Inventory Agent notices", body: "When an item hits its reorder point it calculates how much to buy and hands a request over." },
  { icon: Handshake, title: "Procurement Agent sources", body: "It asks suppliers for quotes, reads their (messy) replies with Claude on Bedrock, ranks them and negotiates once." },
  { icon: ShieldCheck, title: "A person stays in control", body: "Purchases follow the approval policy. Here it auto-approves small ones; in your sandbox, you decide." },
];

export function HowItWorks() {
  const dismissed = useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    read,
    () => true, // server render: hidden, so it never flashes
  );
  const world = useWorld();
  const [busy, setBusy] = useState(false);

  if (dismissed) {
    return (
      <button onClick={() => write(false)} className="inline-flex items-center gap-1 text-xs text-muted hover:text-text">
        <HelpCircle className="h-3.5 w-3.5" /> How this works
      </button>
    );
  }
  return (
    <section className="relative rounded-lg border border-accent/25 bg-accent-soft/40 p-4">
      <button onClick={() => write(true)} className="absolute right-2 top-2 rounded p-1 text-muted hover:bg-hover hover:text-text" aria-label="Hide">
        <X className="h-4 w-4" />
      </button>
      <h2 className="text-sm font-semibold">How this works</h2>
      <ol className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, body }, i) => (
          <li key={title} className="flex gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-accent">
              <Icon className="h-4 w-4" />
            </span>
            <span className="text-sm">
              <span className="font-medium">
                {i + 1}. {title}
              </span>
              <span className="block text-xs text-muted">{body}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
        <span>The shop, suppliers and prices are fictional. Every event below is real, recorded by the engine.</span>
        {!world.isSandbox && (
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await world.openSandbox().finally(() => setBusy(false));
            }}
            className="font-medium text-accent hover:underline"
          >
            Be the approver: open your own sandbox →
          </button>
        )}
      </div>
    </section>
  );
}
