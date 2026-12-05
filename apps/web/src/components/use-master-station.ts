"use client";

import { useEffect, useRef, useState } from "react";
import { WebSerialTransport, type WebSerialPortLike } from "@o-tid/device-transport";
import type { TrafficEntry } from "../lib/station-read-runner";

type SerialNavigator = Navigator & { serial?: { requestPort(): Promise<WebSerialPortLike> } };

/** Sant när webbläsaren har Web Serial (Chrome och Edge på dator, Chrome på Android). */
export const hasWebSerial = () => typeof navigator !== "undefined" && Boolean((navigator as SerialNavigator).serial);

/**
 * Ägaren 2026-11-08 och 2026-12-05: huvudstationen över Web Serial för Läs ut enheter (tävlingen) och Kontrollera enheter
 * (klubben). Porten väljs i webbläsaren och öppnas med 38 400 baud; all trafik samlas för råloggen.
 */
export function useMasterStation() {
  const [transport, setTransport] = useState<WebSerialTransport>();
  const [connecting, setConnecting] = useState(false);
  const [problem, setProblem] = useState<"open" | "serial">();
  const traffic = useRef<TrafficEntry[]>([]);
  useEffect(() => () => { void transport?.close(); }, [transport]);

  /** Ger sant när huvudstationen är ansluten. */
  async function connect(): Promise<boolean> {
    const serial = (navigator as SerialNavigator).serial;
    if (!serial) { setProblem("serial"); return false; }
    let port: WebSerialPortLike;
    try { port = await serial.requestPort(); } catch { return false; }
    setConnecting(true); setProblem(undefined);
    const next = new WebSerialTransport(port, { baudRate: 38_400 });
    try { await next.open(); setTransport(next); setProblem(undefined); return true; }
    catch { setProblem("open"); return false; }
    finally { setConnecting(false); }
  }

  function disconnect() { void transport?.close(); setTransport(undefined); }

  return { transport, connecting, problem, clearProblem: () => setProblem(undefined), connect, disconnect, traffic };
}
