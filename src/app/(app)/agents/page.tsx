"use client";

import Link from "next/link";
import { Bot, Cpu, Wrench } from "lucide-react";
import { useAgents } from "@/lib/hooks";
import { ago } from "@/lib/format";
import { Badge, ErrorBanner, PageHeader, Skeleton, StatusIcon } from "@/components/ui";

export default function AgentsPage() {
  const { data: agents, error, refetch } = useAgents();
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Agents"
        subtitle="Two agents and the simulator that feeds them. All three run as deterministic workflow code; Claude (on Amazon Bedrock) reads supplier replies, writes text and answers questions. Each agent's page says exactly where."
      />
      <ErrorBanner error={error} onRetry={refetch} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {!agents
          ? Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-48" />)
          : agents.map((a) => (
              <Link
                key={a.id}
                href={`/agents/${a.id}`}
                className="group flex flex-col rounded-lg border border-border bg-surface p-4 transition-colors hover:border-accent/50 hover:bg-hover/40"
              >
                <div className="flex items-start gap-3">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${a.kind === "ai" ? "bg-accent-soft text-accent" : "bg-hover text-muted"}`}>
                    {a.kind === "ai" ? <Bot className="h-5 w-5" /> : <Cpu className="h-5 w-5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate font-semibold">{a.name}</h2>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                      <StatusIcon status={a.stats.events_last_hour > 0 ? "running" : "idle"} className="h-3 w-3" />
                      {a.stats.events_last_hour > 0 ? "Active" : "Idle"} · {a.role}
                    </div>
                  </div>
                  {a.kind === "deterministic" ? <Badge>Deterministic · not AI</Badge> : <Badge tone="accent">AI agent</Badge>}
                </div>
                <p className="mt-3 line-clamp-3 text-sm text-muted">{a.description}</p>
                <div className="mt-auto flex items-center gap-3 pt-4 text-xs text-muted">
                  <span className="flex items-center gap-1">
                    <Wrench className="h-3.5 w-3.5" /> {a.tools.length} workflow steps
                  </span>
                  <span>{a.stats.events_last_hour} actions in the last hour</span>
                </div>
                {a.stats.last_event && (
                  <div className="mt-2 truncate border-t border-border pt-2 text-xs text-muted">
                    <span className="text-text">{a.stats.last_event.label}</span> · {ago(a.stats.last_event.at)}
                  </div>
                )}
              </Link>
            ))}
      </div>
    </div>
  );
}
