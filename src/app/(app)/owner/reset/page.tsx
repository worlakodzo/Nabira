"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { backend } from "@/lib/backend";
import { Button, Card, ErrorBanner, Field, Input, PageHeader } from "@/components/ui";

export default function ResetPage() {
  return (
    <Suspense>
      <Reset />
    </Suspense>
  );
}

function Reset() {
  const token = useSearchParams().get("token");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    const { error } = await backend().auth.resetPassword({ token, newPassword: password });
    setBusy(false);
    if (error) return setError(error.code === "PASSWORD_TOO_SHORT" ? "Use at least 12 characters." : (error.message ?? "That link didn't work. Request a new one."));
    setDone(true);
  }

  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Set your password" />
      <Card>
        {!token ? (
          <p className="p-4 text-sm text-muted">This link is missing its token. Request a new one from the owner page.</p>
        ) : done ? (
          <p className="p-4 text-sm">
            Password set.{" "}
            <Link href="/owner" className="text-accent hover:underline">
              Sign in
            </Link>
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-3 p-4">
            <Field label="New password" hint="At least 12 characters.">
              <Input type="password" autoComplete="new-password" minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            {error && <ErrorBanner error={new Error(error)} />}
            <Button type="submit" variant="primary" loading={busy}>
              Save password
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
