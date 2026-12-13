"use client";

// Any page crash lands here, inside the shell, instead of a blank browser error screen.

import Link from "next/link";
import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui";

export default function PageError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("[page] crashed:", error);
  }, [error]);
  return (
    <div className="mx-auto mt-16 max-w-md rounded-lg border border-border bg-surface p-6 text-center">
      <TriangleAlert className="mx-auto h-7 w-7 text-warning" />
      <h1 className="mt-3 text-base font-semibold">This part of the page hit a problem</h1>
      <p className="mt-1 text-sm text-muted">The agents keep running in the background. Try again, or go back to the live view.</p>
      {error.digest && <p className="mt-2 font-mono text-[11px] text-muted">ref {error.digest}</p>}
      <div className="mt-4 flex justify-center gap-2">
        <Button variant="primary" onClick={() => retry()}>
          Try again
        </Button>
        <Link href="/" className="inline-flex h-8 items-center rounded-md border border-border px-3 text-sm hover:bg-hover">
          Live view
        </Link>
      </div>
    </div>
  );
}
