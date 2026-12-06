"use client";

import { useEffect, useRef, useState } from "react";
import type { ByteTransport } from "@o-tid/device-transport";
import { POLL_INTERVAL_MS } from "@o-tid/sportident";
import { AutoSeries, type AutoTick } from "../../lib/auto-series";
import { pollStation, setMasterMode, type TrafficEntry } from "../../lib/station-read-runner";

const STORAGE_KEY = "otid.club-units.auto";

/** Valet «Läs automatiskt när en enhet läggs på», sparat i webbläsaren (av som förval). */
export function useAutoOption(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => { try { setOn(localStorage.getItem(STORAGE_KEY) === "1"); } catch { /* utan lagring: av */ } }, []);
  return [on, (next: boolean) => { setOn(next); try { localStorage.setItem(STORAGE_KEY, next ? "1" : "0"); } catch { /* utan lagring */ } }];
}

/**
 * Ägaren 2026-12-06: kör `AutoSeries` ungefär en gång i sekunden när valet är på och huvudstationen är ansluten. `exclusive` gör att
 * frågorna aldrig går samtidigt som en knapptryckning eller en skrivning på samma port. Pausas när `paused()` är sant och när fliken är
 * dold; huvudstationen ställs då och när serien slutar tillbaka i direktläge.
 */
export function useAutoSeries({ transport, enabled, paused, process, traffic, exclusive }: { transport: ByteTransport | undefined; enabled: boolean;
  paused: () => boolean; process: (serial: number) => Promise<"processed" | "read-error">; traffic: TrafficEntry[];
  exclusive: <T>(work: () => Promise<T>) => Promise<T> }) {
  const [tick, setTick] = useState<AutoTick>();
  const [removal, setRemoval] = useState<number | boolean>(false);
  const autoRef = useRef<AutoSeries>(undefined);
  const deps = useRef({ paused, process });
  useEffect(() => { deps.current = { paused, process }; });

  useEffect(() => {
    if (!enabled || !transport) { setTick(undefined); setRemoval(false); return; }
    const auto = new AutoSeries({
      poll: () => pollStation(transport),
      setRemote: remote => setMasterMode(transport, remote, { traffic }),
      process: serial => deps.current.process(serial)
    });
    autoRef.current = auto;
    let alive = true;
    void (async () => {
      while (alive) {
        const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
        const result = await exclusive(() => auto.tick(!alive || hidden || deps.current.paused())).catch(() => "no-master" as const);
        if (!alive) break;
        setTick(result); setRemoval(auto.waitingForRemoval);
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    })();
    return () => { alive = false; autoRef.current = undefined; void exclusive(() => auto.stop()); };
  }, [enabled, transport, traffic, exclusive]);

  return {
    tick, removal,
    /** Frågor och svar utan enhet (för råloggen). */
    stats: () => autoRef.current?.stats,
    /** En knapptryckning eller skrivning har ställt huvudstationen i direktläge. */
    masterChanged: () => autoRef.current?.masterChanged()
  };
}
