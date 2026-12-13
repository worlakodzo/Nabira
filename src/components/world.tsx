"use client";

// Which world the UI shows: the public showcase, or this browser's sandbox.
// The sandbox id lives in an HttpOnly cookie; GET /api/sandbox tells us whether it exists.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Mode = "showcase" | "sandbox";

interface WorldContextValue {
  worldId: string;
  mode: Mode;
  isSandbox: boolean;
  /** true once we know whether a sandbox exists */
  ready: boolean;
  sandboxId: string | null;
  showShowcase: () => void;
  /** Opens the sandbox, creating one if needed. */
  openSandbox: () => Promise<void>;
  /** Throws away the current sandbox and creates a fresh one. */
  newSandbox: () => Promise<void>;
  busy: boolean;
  /** Why the last sandbox action failed (rate limit, network), for the top bar. */
  error: string | null;
}

const WorldContext = createContext<WorldContextValue | null>(null);
const STORAGE_KEY = "nabira.world";

function readMode(): Mode {
  try {
    return localStorage.getItem(STORAGE_KEY) === "sandbox" ? "sandbox" : "showcase";
  } catch {
    return "showcase";
  }
}

function writeMode(mode: Mode) {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* private mode: fine, it just won't be remembered */
  }
}

function WorldStateProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("showcase");
  const [sandboxId, setSandboxId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ world_id: string | null }>("/api/sandbox")
      .then((r) => {
        if (cancelled) return;
        setSandboxId(r.world_id);
        setMode(r.world_id && readMode() === "sandbox" ? "sandbox" : "showcase");
      })
      .catch(() => setMode("showcase"))
      .finally(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const showShowcase = useCallback(() => {
    setMode("showcase");
    writeMode("showcase");
  }, []);

  const create = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ world_id: string }>("/api/sandbox", { method: "POST" });
      queryClient.removeQueries();
      setSandboxId(r.world_id);
      setMode("sandbox");
      writeMode("sandbox");
    } catch (e) {
      setError((e as Error).message || "Couldn't create a sandbox. Try again.");
    } finally {
      setBusy(false);
    }
  }, [queryClient]);

  const openSandbox = useCallback(async () => {
    if (sandboxId) {
      setMode("sandbox");
      writeMode("sandbox");
      return;
    }
    await create();
  }, [sandboxId, create]);

  const value = useMemo<WorldContextValue>(() => {
    const worldId = mode === "sandbox" && sandboxId ? sandboxId : "showcase";
    return {
      worldId,
      mode: worldId === "showcase" ? "showcase" : "sandbox",
      isSandbox: worldId !== "showcase",
      ready,
      sandboxId,
      showShowcase,
      openSandbox,
      newSandbox: create,
      busy,
      error,
    };
  }, [mode, sandboxId, ready, showShowcase, openSandbox, create, busy, error]);

  return <WorldContext.Provider value={value}>{children}</WorldContext.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 1000, retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <WorldStateProvider>{children}</WorldStateProvider>
    </QueryClientProvider>
  );
}

export function useWorld(): WorldContextValue {
  const ctx = useContext(WorldContext);
  if (!ctx) throw new Error("useWorld outside <Providers>");
  return ctx;
}
