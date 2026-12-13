"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Bot, Info, MessageSquare, ScrollText, ShieldCheck, SlidersHorizontal, Workflow, Zap, Activity as ActivityIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { useAgent, useAgentActivity } from "@/lib/hooks";
import { ACTOR_LABEL, ago, clock, money, strategyLabel } from "@/lib/format";
import type { AgentDetail } from "@/lib/api";
import { CHAT_TOOLS } from "@/agents/definitions";
import { Badge, Button, EmptyState, ErrorBanner, Skeleton, StatusIcon } from "@/components/ui";
import { Markdown } from "@/components/ui/Markdown";
import { useWorld } from "@/components/world";
import { api, w } from "@/lib/api";

type Page = "overview" | "instructions" | "tools" | "permissions" | "triggers" | "handoffs";

const GROUPS: { label: string; pages: { id: Page; label: string; icon: typeof Info }[] }[] = [
  { label: "Agent", pages: [{ id: "overview", label: "Overview", icon: Info }, { id: "instructions", label: "Instructions", icon: ScrollText }] },
  { label: "Abilities", pages: [{ id: "tools", label: "Tools", icon: SlidersHorizontal }, { id: "permissions", label: "Permissions", icon: ShieldCheck }] },
  { label: "Automation", pages: [{ id: "triggers", label: "Triggers", icon: Zap }, { id: "handoffs", label: "Handoffs", icon: Workflow }] },
];

const SUBTITLES: Record<Page, string> = {
  overview: "Who this agent is, at a glance.",
  instructions: "The system prompt for this agent's \"Try it\" chat. Workflow decisions don't use it: the engine makes them.",
  tools: "The workflow steps the engine runs for this agent (code), and the read-only tools Claude may use in \"Try it\".",
  permissions: "What it may do without asking. Set in Settings → Approvals.",
  triggers: "What starts it.",
  handoffs: "Who it passes work to, and what it passes.",
};

export default function AgentDetailPage() {
  const { agentId } = useParams<{ agentId: string }>();
  const { data: agent, error, refetch } = useAgent(agentId);
  const [page, setPage] = useState<Page>("overview");
  const [panel, setPanel] = useState<"activity" | "try">("activity");

  if (error) return <ErrorBanner error={error} onRetry={refetch} />;
  if (!agent) return <Skeleton className="h-[70vh]" />;

  const counts: Partial<Record<Page, number>> = { tools: agent.tools.length, triggers: agent.triggers.length, handoffs: agent.handoffs.length };

  return (
    <div className="-mx-4 -my-5 flex min-h-[calc(100vh-3.5rem)] flex-col md:-mx-6">
      <header className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-3 md:px-6">
        <Link href="/agents" className="rounded p-1 text-muted hover:bg-hover hover:text-text" aria-label="Back to agents">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <div className="text-[11px] text-muted">Agents / {agent.name}</div>
          <div className="flex items-center gap-2">
            <h1 className="truncate text-base font-semibold">{agent.name}</h1>
            <Badge tone={agent.stats.events_last_hour > 0 ? "success" : "neutral"}>
              <span className={cn("h-1.5 w-1.5 rounded-full", agent.stats.events_last_hour > 0 ? "bg-success" : "bg-muted")} />
              {agent.stats.events_last_hour > 0 ? "Active" : "Idle"}
            </Badge>
            {agent.kind === "deterministic" ? (
              <Badge>Deterministic · not AI</Badge>
            ) : (
              <Badge tone="accent" title="Runs as deterministic code; Claude is used only where the Overview lists">
                AI agent
              </Badge>
            )}
          </div>
          <div className="text-xs text-muted">{agent.role}</div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* left sub-nav */}
        <nav className="flex shrink-0 gap-4 overflow-x-auto border-b border-border bg-surface-muted px-4 py-3 lg:w-56 lg:flex-col lg:gap-5 lg:border-b-0 lg:border-r lg:px-3 lg:py-5">
          {GROUPS.map((g) => (
            <div key={g.label} className="shrink-0">
              <div className="mb-1.5 hidden px-2 text-[11px] font-semibold uppercase tracking-wide text-muted lg:block">{g.label}</div>
              <div className="flex gap-1 lg:flex-col">
                {g.pages.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    onClick={() => setPage(id)}
                    className={cn(
                      "flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-sm",
                      page === id ? "bg-accent-soft font-medium text-accent" : "text-muted hover:bg-hover hover:text-text",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="flex-1 text-left">{label}</span>
                    {counts[id] !== undefined && <span className="text-xs text-muted">{counts[id]}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* centre */}
        <div className="min-w-0 flex-1 px-4 py-5 md:px-8">
          <h2 className="text-lg font-semibold">{[...GROUPS.flatMap((g) => g.pages)].find((p) => p.id === page)!.label}</h2>
          <p className="mb-5 text-sm text-muted">{SUBTITLES[page]}</p>
          {page === "overview" && <Overview agent={agent} />}
          {page === "instructions" && <Instructions agent={agent} />}
          {page === "tools" && <Tools agent={agent} />}
          {page === "permissions" && <Permissions agent={agent} />}
          {page === "triggers" && <Triggers agent={agent} />}
          {page === "handoffs" && <Handoffs agent={agent} />}
        </div>

        {/* right panel */}
        <aside className="flex min-h-[420px] shrink-0 flex-col border-t border-border bg-surface lg:w-[360px] lg:border-l lg:border-t-0">
          <div className="flex gap-1 border-b border-border p-2">
            {(
              [
                ["activity", "Activity", ActivityIcon],
                ["try", "Try it", MessageSquare],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setPanel(id)}
                className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm", panel === id ? "bg-hover font-medium" : "text-muted hover:text-text")}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
          {panel === "activity" ? <ActivityPanel actor={agent.actor} /> : <TryIt agent={agent} />}
        </aside>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mb-5 rounded-lg border border-border bg-surface px-4 pb-4 pt-1">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function Overview({ agent }: { agent: AgentDetail }) {
  const writes = agent.tools.filter((t) => t.access === "write").length;
  const gated = agent.tools.filter((t) => t.gated).length;
  return (
    <>
      <Section title="About this agent">
        <dl className="grid gap-3 text-sm sm:grid-cols-[120px_1fr]">
          <dt className="text-muted">Name</dt>
          <dd>{agent.name}</dd>
          <dt className="text-muted">Role</dt>
          <dd>{agent.role}</dd>
          <dt className="text-muted">Description</dt>
          <dd>{agent.description}</dd>
          <dt className="text-muted">How it runs</dt>
          <dd>{agent.runs}</dd>
        </dl>
      </Section>
      <Section title="Where Claude is used">
        {agent.aiUses.length === 0 ? (
          <p className="text-sm text-muted">Never. This is plain code; no model is involved.</p>
        ) : (
          <>
            <ul className="divide-y divide-border text-sm">
              {agent.aiUses.map((u) => (
                <li key={u.what} className="py-2">
                  <div>{u.what}</div>
                  <div className="text-xs text-muted">
                    {u.when} · if unavailable: {u.fallback}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">Model: Claude Opus 5.5 on Amazon Bedrock. Everything else this agent does is deterministic engine code.</p>
          </>
        )}
      </Section>
      <Section title="At a glance">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Steps", agent.tools.length, "run by the engine"],
            ["Ask first", `${gated}/${writes}`, "writes need approval"],
            ["Triggers", agent.triggers.length, "start it on its own"],
            ["Handoffs", agent.handoffs.length, "to others"],
          ].map(([label, value, hint]) => (
            <div key={label as string} className="rounded-md border border-border px-3 py-2.5">
              <div className="text-xs text-muted">{label}</div>
              <div className="text-xl font-semibold">{value}</div>
              <div className="text-[11px] text-muted">{hint}</div>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Status">
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <div className="text-muted">Last hour</div>
            <div>{agent.stats.events_last_hour} actions</div>
          </div>
          <div>
            <div className="text-muted">Last action</div>
            <div>{agent.stats.last_event ? `${agent.stats.last_event.label} · ${ago(agent.stats.last_event.at)}` : "None yet"}</div>
          </div>
        </div>
      </Section>
    </>
  );
}

function Instructions({ agent }: { agent: AgentDetail }) {
  return (
    <>
      <Section title="System instructions">
        <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">{agent.instructions}</pre>
      </Section>
      {agent.examples.length > 0 && (
        <Section title="Things you can ask it">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {agent.examples.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function Tools({ agent }: { agent: AgentDetail }) {
  return (
    <>
      <h3 className="mb-2 text-sm font-semibold">Workflow steps</h3>
      <p className="mb-3 text-xs text-muted">Run by the workflow engine in order. Deterministic code; Claude does not choose or call these.</p>
      <div className="space-y-2">
        {agent.tools.map((t) => (
          <div key={t.name} className="rounded-lg border border-border bg-surface px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <code className="text-sm font-semibold">{t.name}</code>
              <Badge tone={t.access === "read" ? "neutral" : "info"}>{t.access === "read" ? "Read-only" : "Writes"}</Badge>
              {t.gated && <Badge tone="warning">Needs approval</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted">{t.description}</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span>
                Input: <code>{Object.keys(t.input).length ? Object.entries(t.input).map(([k, v]) => `${k}: ${v}`).join(", ") : "none"}</code>
              </span>
              <span>
                Code: <code>{t.implementedBy}</code>
              </span>
            </div>
          </div>
        ))}
      </div>
      {agent.kind === "ai" && (
        <>
          <h3 className="mb-2 mt-6 text-sm font-semibold">&quot;Try it&quot; chat tools</h3>
          <p className="mb-3 text-xs text-muted">The only tools Claude can call, and only in chat. All read-only: it can look things up, not change anything.</p>
          <div className="space-y-2">
            {CHAT_TOOLS.map((t) => (
              <div key={t.name} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2.5">
                <code className="text-sm font-semibold">{t.name}</code>
                <Badge>Read-only</Badge>
                <span className="text-sm text-muted">{t.description}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Permissions({ agent }: { agent: AgentDetail }) {
  const p = agent.policy;
  if (!p) return null;
  if (agent.id !== "procurement")
    return (
      <Section title="Spending">
        <p className="text-sm text-muted">This agent never spends money. Purchases are made only by the Procurement Agent, under the approval policy.</p>
      </Section>
    );
  const mode =
    p.approvalMode === "human"
      ? "Always ask a person"
      : p.approvalMode === "threshold"
        ? `Ask above ${money(p.autoApproveLimit, p.currency)}`
        : `Fully autonomous${p.autonomousMaxPurchase > 0 ? `, up to ${money(p.autonomousMaxPurchase, p.currency)} per purchase` : ""}`;
  return (
    <>
      <Section title="Purchase approval">
        <dl className="grid gap-3 text-sm sm:grid-cols-[180px_1fr]">
          <dt className="text-muted">Human in the loop</dt>
          <dd className="font-medium">{mode}</dd>
          <dt className="text-muted">Daily spend cap</dt>
          <dd>{p.dailySpendCap > 0 ? money(p.dailySpendCap, p.currency) : "None"}</dd>
          <dt className="text-muted">Suppliers on hold</dt>
          <dd>Always need a person</dd>
          <dt className="text-muted">Purchase orders</dt>
          <dd>Never without an approval record; one per run</dd>
        </dl>
      </Section>
      <Section title="How it ranks quotes">
        <dl className="grid gap-3 text-sm sm:grid-cols-[180px_1fr]">
          <dt className="text-muted">Default strategy</dt>
          <dd>{strategyLabel(p.strategy)}</dd>
          <dt className="text-muted">Best-value weights</dt>
          <dd>
            Price {Math.round(p.weights.price * 100)}% · Delivery {Math.round(p.weights.delivery * 100)}% · Availability {Math.round(p.weights.availability * 100)}%
          </dd>
          <dt className="text-muted">Negotiation</dt>
          <dd>{p.negotiationEnabled ? "One counter-offer when the best-ranked supplier isn't the cheapest" : "Off"}</dd>
        </dl>
      </Section>
      <p className="text-xs text-muted">Change these in Settings (sandbox only).</p>
    </>
  );
}

function Triggers({ agent }: { agent: AgentDetail }) {
  return (
    <div className="space-y-2">
      {agent.triggers.map((t) => (
        <div key={t.label} className="flex items-start gap-3 rounded-lg border border-border bg-surface px-4 py-3">
          <Zap className="mt-0.5 h-4 w-4 text-warning" />
          <div>
            <div className="text-sm font-medium">{t.label}</div>
            <div className="text-sm text-muted">{t.detail}</div>
          </div>
          <Badge className="ml-auto">{t.type}</Badge>
        </div>
      ))}
    </div>
  );
}

function Handoffs({ agent }: { agent: AgentDetail }) {
  if (!agent.handoffs.length) return <EmptyState title="No handoffs">This one only feeds the stock ledger; the Inventory Agent picks it up from there.</EmptyState>;
  return (
    <div className="space-y-2">
      {agent.handoffs.map((h) => (
        <div key={h.label} className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-medium">{agent.name}</span>
            <span className="text-muted">→</span>
            <span className="font-medium">{h.to === "human" ? "Approver (person or policy)" : h.to === "inventory" ? "Inventory Agent" : "Procurement Agent"}</span>
            <Badge tone="accent" className="ml-auto">
              {h.label}
            </Badge>
          </div>
          <pre className="mt-2 overflow-x-auto rounded-md bg-surface-muted px-3 py-2 text-xs">{h.payload}</pre>
        </div>
      ))}
    </div>
  );
}

function ActivityPanel({ actor }: { actor: string }) {
  const { data: events, isLoading } = useAgentActivity(actor);
  if (isLoading) return <div className="p-4"><Skeleton className="h-40" /></div>;
  if (!events?.length) return <EmptyState icon={<Bot className="h-6 w-6" />} title="No activity yet">Actions show up here as soon as the agent does something.</EmptyState>;
  return (
    <ol className="min-h-0 flex-1 overflow-y-auto lg:max-h-[calc(100vh-11rem)]">
      {events.map((e) => (
        <li key={e.id} className="border-b border-border/60 px-4 py-2.5">
          <div className="flex items-center gap-2 text-[11px] text-muted">
            <StatusIcon status={e.level === "error" ? "failed" : e.level === "warning" ? "waiting" : "done"} className="h-3 w-3" />
            <span>{ACTOR_LABEL[e.actor]}</span>
            <span className="ml-auto tabular-nums">{clock(e.at)}</span>
          </div>
          <div className="mt-0.5 text-[13px]">{e.label}</div>
          {e.detail && <div className="mt-0.5 line-clamp-3 whitespace-pre-line text-xs text-muted">{e.detail}</div>}
        </li>
      ))}
    </ol>
  );
}

interface Turn {
  role: "user" | "assistant";
  content: string;
  tools?: string[];
  error?: boolean;
}

function TryIt({ agent }: { agent: AgentDetail }) {
  const { worldId } = useWorld();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // braces matter: scrollIntoView can return a Promise, and an effect may only return a cleanup function
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, busy]);

  if (agent.kind === "deterministic") return <EmptyState title="Nothing to chat with">The simulator is plain code, not an AI agent.</EmptyState>;

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    const history = [...turns.filter((t) => !t.error), { role: "user" as const, content: question }];
    setTurns((t) => [...t, { role: "user", content: question }]);
    setDraft("");
    setBusy(true);
    try {
      const r = await api<{ reply: string; tools_used: string[] }>(w(worldId, `/agents/${agent.id}/chat`), {
        method: "POST",
        // the server accepts the last 12 turns, starting with a question
        body: { messages: trimHistory(history).map(({ role, content }) => ({ role, content })) },
      });
      setTurns((t) => [...t, { role: "assistant", content: r.reply, tools: r.tools_used }]);
    } catch (e) {
      setTurns((t) => [...t, { role: "assistant", content: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 lg:max-h-[calc(100vh-15rem)]">
        {turns.length === 0 && (
          <EmptyState icon={<Bot className="h-7 w-7" />} title={`Ask the ${agent.name}`}>
            It answers from this world&apos;s live data with read-only tools. It can&apos;t buy or change anything.
          </EmptyState>
        )}
        {turns.map((t, i) => (
          <div key={i} className={cn("max-w-[92%] rounded-lg px-3 py-2 text-sm", t.role === "user" ? "ml-auto bg-accent text-white" : t.error ? "bg-danger/10 text-danger" : "bg-surface-muted")}>
            {t.role === "assistant" && !t.error ? <Markdown text={t.content} /> : t.content}
            {t.tools && t.tools.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[...new Set(t.tools)].map((name) => (
                  <code key={name} className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                    {name}
                  </code>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="flex w-fit items-center gap-2 rounded-lg bg-surface-muted px-3 py-2 text-sm text-muted">
            <StatusIcon status="running" className="h-3.5 w-3.5" /> Looking it up…
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="space-y-2 border-t border-border p-3">
        {turns.length === 0 && (
          <div className="flex flex-wrap gap-1.5">
            {agent.examples.map((e) => (
              <button key={e} onClick={() => send(e)} className="rounded-full border border-border px-2.5 py-1 text-xs text-muted hover:bg-hover hover:text-text">
                {e}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
          className="flex items-center gap-2"
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={2000}
            placeholder="Message this agent…"
            aria-label={`Message the ${agent.name}`}
            className="h-9 min-w-0 flex-1 rounded-full border border-border bg-surface px-4 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          <Button type="submit" variant="primary" size="sm" className="h-9 w-9 rounded-full p-0" disabled={!draft.trim() || busy} aria-label="Send">
            <ArrowUp className="h-4 w-4" />
          </Button>
        </form>
        <p className="text-center text-[10px] text-muted">Answers come from Claude on Amazon Bedrock using this agent&apos;s read-only tools. Demo data is fictional.</p>
      </div>
    </div>
  );
}

/** Keep at most 12 turns, starting with a user turn (what the API accepts). */
function trimHistory<T extends { role: string }>(turns: T[]): T[] {
  let tail = turns.slice(-12);
  while (tail.length && tail[0].role !== "user") tail = tail.slice(1);
  return tail;
}
