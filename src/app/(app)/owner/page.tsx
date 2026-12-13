"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, LogOut, Plug, RefreshCw, RotateCcw, Unplug } from "lucide-react";
import { backend } from "@/lib/backend";
import { api } from "@/lib/api";
import { ago } from "@/lib/format";
import type { IntegrationStatus } from "@/lib/hooks";
import { Badge, Button, Card, ErrorBanner, Field, Input, PageHeader, Skeleton } from "@/components/ui";

interface Me {
  owner: { id: string; email: string } | null;
  zoho_configured: boolean;
}

export default function OwnerPage() {
  return (
    <Suspense>
      <Owner />
    </Suspense>
  );
}

function Owner() {
  const params = useSearchParams();
  const { data: me, isLoading, refetch } = useQuery({ queryKey: ["owner", "me"], queryFn: () => api<Me>("/api/owner/me") });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Owner" subtitle="Workspace owner tools: connect Zoho Inventory to the live showcase and reset it. Visitors never need to sign in." />
      {params.get("zoho") === "connected" && (
        <div className="mb-4 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
          Connected to {params.get("org")} · {params.get("items")} items synced.
        </div>
      )}
      {params.get("zoho_error") && <div className="mb-4"><ErrorBanner error={new Error(`Zoho: ${params.get("zoho_error")}`)} /></div>}
      {isLoading ? <Skeleton className="h-48" /> : me?.owner ? <Tools me={me} onSignOut={refetch} /> : <SignIn onSignedIn={refetch} />}
    </div>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await backend().auth.signIn.email({ email, password });
    setBusy(false);
    if (error) return setError(error.status === 0 ? "Can't reach the sign-in server. Try again." : error.code === "INVALID_EMAIL_OR_PASSWORD" ? "Wrong email or password." : (error.message ?? "Sign-in failed."));
    onSignedIn();
  }

  async function forgot() {
    if (!email) return setError("Enter your email first.");
    setError(null);
    await backend().auth.requestPasswordReset({ email, redirectTo: `${window.location.origin}/owner/reset` });
    setNotice("If that email has an owner account, a reset link is on its way.");
  }

  return (
    <Card title="Sign in" className="max-w-md">
      <form onSubmit={signIn} className="space-y-3 p-4">
        <Field label="Email">
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        {error && <ErrorBanner error={new Error(error)} />}
        {notice && <p className="text-sm text-success">{notice}</p>}
        <div className="flex items-center justify-between">
          <button type="button" onClick={forgot} className="text-sm text-accent hover:underline">
            Set or reset password
          </button>
          <Button type="submit" variant="primary" loading={busy}>
            <KeyRound className="h-4 w-4" /> Sign in
          </Button>
        </div>
        <p className="text-xs text-muted">Owner accounts are created by the workspace admin; there&apos;s no public sign-up.</p>
      </form>
    </Card>
  );
}

function Tools({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const qc = useQueryClient();
  const { data: integ } = useQuery({
    queryKey: ["owner", "showcase-integrations"],
    queryFn: () => api<{ active_source: string; integrations: IntegrationStatus[] }>("/api/w/showcase/integrations"),
    refetchInterval: 5000,
  });
  const zoho = integ?.integrations.find((i) => i.provider === "zoho_inventory");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function act(name: string, fn: () => Promise<string>) {
    setBusy(name);
    setError(null);
    setMessage(null);
    try {
      setMessage(await fn());
      qc.invalidateQueries();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card
        title="Signed in"
        actions={
          <Button size="sm" variant="ghost" onClick={async () => (await backend().auth.signOut(), onSignOut())}>
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </Button>
        }
      >
        <p className="px-4 py-3 text-sm">
          {me.owner!.email} <Badge tone="accent">Owner</Badge>
        </p>
      </Card>

      <Card title="Zoho Inventory (live showcase)" actions={zoho?.status === "connected" ? <Badge tone="success">Connected</Badge> : zoho?.status === "error" ? <Badge tone="danger">Error</Badge> : <Badge>Not connected</Badge>}>
        <div className="space-y-3 p-4 text-sm">
          {!me.zoho_configured ? (
            <p className="text-muted">Zoho isn&apos;t configured on this deployment yet (ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, NABIRA_ENCRYPTION_KEY). See docs/08-integrations.md.</p>
          ) : zoho?.status === "connected" || zoho?.status === "error" || zoho?.status === "syncing" ? (
            <>
              <p>
                <span className="font-medium">{zoho.org_name}</span> · {zoho.items} items · last sync {ago(zoho.last_synced_at)}
              </p>
              {zoho.last_error && <ErrorBanner error={new Error(zoho.last_error)} />}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" loading={busy === "sync"} onClick={() => act("sync", async () => {
                  const r = await api<{ items: number; vendors: number; new_items: number }>("/api/integrations/zoho/sync", { method: "POST" });
                  return `Synced ${r.items} items (${r.new_items} new) and ${r.vendors} vendors.`;
                })}>
                  <RefreshCw className="h-3.5 w-3.5" /> Sync now
                </Button>
                <Button size="sm" variant="danger" loading={busy === "disconnect"} onClick={() => window.confirm("Disconnect Zoho? Its items are archived and the showcase returns to the internal inventory.") && act("disconnect", async () => {
                  await api("/api/integrations/zoho", { method: "DELETE" });
                  return "Disconnected.";
                })}>
                  <Unplug className="h-3.5 w-3.5" /> Disconnect
                </Button>
              </div>
              <p className="text-xs text-muted">
                Make Zoho the showcase&apos;s inventory with the owner switch below, or keep the internal inventory and use Zoho only as a demo of the connection.
              </p>
            </>
          ) : (
            <>
              <p className="text-muted">Connect a Zoho Inventory organization. Nabira reads items and vendors, and writes approved purchases as purchase orders. It never changes Zoho stock.</p>
              {/* full navigation: the API route redirects to Zoho's consent screen */}
              <a href="/api/integrations/zoho/connect" className="inline-flex h-7 items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-medium text-white hover:brightness-110">
                <Plug className="h-3.5 w-3.5" /> Connect Zoho Inventory
              </a>
            </>
          )}
        </div>
      </Card>

      <Card title="Live showcase">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <p className="text-muted">Active inventory: <span className="font-medium text-text">{integ?.active_source ?? "…"}</span>. Resetting restores the demo items and suppliers and clears runs and orders.</p>
          <div className="flex gap-2">
            {zoho?.status === "connected" && (
              <Button size="sm" loading={busy === "source"} onClick={() => act("source", async () => {
                const next = integ?.active_source === "zoho_inventory" ? "internal" : "zoho_inventory";
                await api("/api/owner/showcase-source", { method: "POST", body: { source: next } });
                return `Showcase now uses ${next === "internal" ? "the internal inventory" : "Zoho Inventory"}.`;
              })}>
                Use {integ?.active_source === "zoho_inventory" ? "internal inventory" : "Zoho"}
              </Button>
            )}
            <Button size="sm" variant="danger" loading={busy === "reset"} onClick={() => window.confirm("Reset the live showcase for everyone?") && act("reset", async () => {
              await api("/api/owner/showcase-reset", { method: "POST" });
              return "Showcase reset.";
            })}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset showcase
            </Button>
          </div>
        </div>
      </Card>

      {message && <p className="text-sm text-success">{message}</p>}
      {error && <ErrorBanner error={new Error(error)} />}
      <p className="text-xs text-muted">
        <Link href="/" className="text-accent hover:underline">
          Back to the live showcase
        </Link>
      </p>
    </div>
  );
}
