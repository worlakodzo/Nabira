"use client";

// Polls the event cursor and turns new events into edge pulses, spaced out so a
// burst (four RFQs at once) still reads as a sequence on the canvas.

import { useEffect, useRef, useState } from "react";
import { api, w, type LiveEvent } from "@/lib/api";
import { edgeForEvent, pulseColor, type Pulse } from "./graph";

const POLL_MS = 2500;
const SPACING_MS = 550;
const PULSE_MS = 1500;
const KEEP = 150;

export function useLiveFeed(worldId: string, ready: boolean) {
  const [events, setEvents] = useState<LiveEvent[]>([]); // newest first
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const [error, setError] = useState<string | null>(null);
  const cursor = useRef<number | null>(null);
  const queue = useRef<LiveEvent[]>([]);

  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    let pollTimer: ReturnType<typeof setTimeout>;
    // The Live page remounts per world, so state starts empty here.
    cursor.current = null;
    queue.current = [];

    const poll = async () => {
      try {
        const first = cursor.current === null;
        const q = first ? "limit=40" : `after=${cursor.current}&limit=200`;
        const r = await api<{ events: LiveEvent[]; cursor: number }>(w(worldId, `/events?${q}`));
        if (stopped) return;
        cursor.current = r.cursor;
        if (r.events.length) {
          setEvents((prev) => {
            const seen = new Set(prev.map((e) => e.id));
            const fresh = r.events.filter((e) => !seen.has(e.id));
            return [...fresh.reverse(), ...prev].slice(0, KEEP);
          });
          // history on first load is listed, not animated
          if (!first) queue.current.push(...r.events);
        }
        setError(null);
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
      if (!stopped) pollTimer = setTimeout(poll, POLL_MS);
    };
    poll();

    const release = setInterval(() => {
      const now = Date.now();
      let next: LiveEvent | undefined;
      while ((next = queue.current.shift())) {
        const edge = edgeForEvent(next);
        if (edge) break;
      }
      setPulses((prev) => {
        const alive = prev.filter((p) => p.until > now);
        if (!next) return alive.length === prev.length ? prev : alive;
        const edge = edgeForEvent(next)!;
        return [...alive, { key: `${next.id}`, edgeId: edge.edgeId, reverse: edge.reverse, color: pulseColor(next), until: now + PULSE_MS }];
      });
    }, SPACING_MS);

    return () => {
      stopped = true;
      clearTimeout(pollTimer);
      clearInterval(release);
    };
  }, [worldId, ready]);

  return { events, pulses, error };
}
