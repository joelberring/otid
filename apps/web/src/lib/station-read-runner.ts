import type { ByteTransport } from "@o-tid/device-transport";
import {
  MasterModeSession, POLL_TIMEOUT_MS, StationPollSession, StationReadSession, StationWriteSession, type StationReport, type StationWritePlan,
  type StationWriteReport
} from "@o-tid/sportident";

/**
 * Ägaren 2026-11-08: kör `StationReadSession` (utläsning) eller `StationWriteSession` (inställning) mot en ansluten
 * huvudstation (Web Serial). Tidsgräns per svar; all trafik sparas för råloggen. Ger rapporten, eller ett fel som kan visas.
 */
export type StationReadProblem = "no-station" | "timeout" | "nak" | "unexpected" | "transport" | "invalid-plan" | "wrong-unit";
export class StationReadError extends Error {
  constructor(readonly problem: StationReadProblem) { super(problem); }
}
export interface TrafficEntry { readonly at: number; readonly direction: "in" | "out"; readonly hex: string }
const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join(" ");

type Output<E> = { readonly send: readonly Uint8Array[]; readonly events: readonly E[]; readonly delayMs?: number | undefined };
interface Session<E> { start(): Output<E>; receive(chunk: Uint8Array): Output<E>; timeout(): Output<E>; readonly expectsResponse: boolean }
type Settle<R> = (event: unknown) => { done: R } | { error: StationReadProblem } | { progress: [number, number] } | undefined;

function run<E, R>(transport: ByteTransport, session: Session<E>, settle: Settle<R>, options: { timeoutMs?: number;
  onProgress?: (done: number, total: number) => void; traffic: TrafficEntry[]; now?: (() => number) | undefined }): Promise<R> {
  const timeoutMs = options.timeoutMs ?? 2000;
  // Tiderna i råloggen (också för klockans fel mitt i GET_TIME); `now` bara i tester.
  const clock = options.now ?? Date.now;
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    // Ett fördröjt kommando (nytt försök efter NAK) skickas först då; tidsgränsen räknas från det.
    let sendsAt = 0;
    let unsubscribe = () => {};
    const finish = (error?: StationReadError, value?: R) => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      if (value !== undefined) resolve(value); else reject(error ?? new StationReadError("unexpected"));
    };
    const write = (bytes: readonly Uint8Array[]) => {
      if (finished) return;
      for (const command of bytes) {
        options.traffic.push({ at: clock(), direction: "out", hex: hex(command) });
        transport.write(command).catch(() => finish(new StationReadError("transport")));
      }
    };
    const handle = (output: Output<E>) => {
      // Ägaren 2026-12-06: ett nytt försök efter NAK skickas efter en stund (`delayMs`); tidsgränsen räknas från då.
      const delay = output.delayMs ?? 0;
      if (delay > 0) { sendsAt = Date.now() + delay; setTimeout(() => write(output.send), delay); } else write(output.send);
      for (const event of output.events) {
        const settled = settle(event);
        if (!settled) continue;
        if ("progress" in settled) options.onProgress?.(...settled.progress);
        else if ("done" in settled) finish(undefined, settled.done);
        else finish(new StationReadError(settled.error));
      }
      if (timer) clearTimeout(timer);
      if (!finished && session.expectsResponse) timer = setTimeout(() => handle(session.timeout()),
        timeoutMs + Math.max(0, sendsAt - Date.now()));
    };
    unsubscribe = transport.onBytes(chunk => {
      options.traffic.push({ at: clock(), direction: "in", hex: hex(chunk) });
      handle(session.receive(chunk));
    });
    handle(session.start());
  });
}

/** `backup: false`: backupminnet (bricknumren) läses inte (Kontrollera enheter, ägaren 2026-12-06). */
export function readStation(transport: ByteTransport, options: { remote: boolean; backup?: boolean; timeoutMs?: number;
  onProgress?: (done: number, total: number) => void; traffic: TrafficEntry[]; now?: (() => number) | undefined }): Promise<{ report: StationReport }> {
  return run(transport, new StationReadSession({ remote: options.remote, ...(options.backup !== undefined ? { backup: options.backup } : {}) }), event => {
    const e = event as { type: string; done?: number; total?: number; report?: StationReport; reason?: StationReadProblem };
    if (e.type === "progress") return { progress: [e.done!, e.total!] };
    if (e.type === "station-read") return { done: { report: e.report! } };
    if (e.type === "no-station") return { error: "no-station" };
    if (e.type === "read-failed") return { error: e.reason! };
    return undefined;
  }, options);
}

export function writeStation(transport: ByteTransport, plan: StationWritePlan, options: { remote: boolean; timeoutMs?: number; traffic: TrafficEntry[];
  now?: (() => number) | undefined })
  : Promise<StationWriteReport> {
  return run(transport, new StationWriteSession(plan, { remote: options.remote }), event => {
    const e = event as { type: string; report?: StationWriteReport; reason?: StationReadProblem };
    if (e.type === "station-written") return { done: e.report! };
    if (e.type === "no-station") return { error: "no-station" };
    if (e.type === "write-failed") return { error: e.reason! };
    return undefined;
  }, options);
}

/**
 * Ägaren 2026-12-06 (läs automatiskt): frågar efter serienumret på enheten mot huvudstationen (som redan står i fjärrläge). Ger
 * serienumret, eller null när ingen enhet svarade (NAK eller tystnad). Frågorna skrivs inte i råloggen; bara antalet räknas.
 */
export function pollStation(transport: ByteTransport, options: { timeoutMs?: number; now?: (() => number) | undefined } = {})
  : Promise<number | null> {
  return run(transport, new StationPollSession(), event => {
    const e = event as { type: string; serialNumber?: number };
    if (e.type === "present") return { done: e.serialNumber! };
    if (e.type === "absent") return { done: -1 };
    return undefined;
  }, { traffic: [], timeoutMs: options.timeoutMs ?? POLL_TIMEOUT_MS, now: options.now }).then(serial => serial < 0 ? null : serial);
}

/** Huvudstationen i fjärr- eller direktläge; ger sant när den svarade. Kommandot skrivs i råloggen. */
export function setMasterMode(transport: ByteTransport, remote: boolean, options: { traffic: TrafficEntry[]; timeoutMs?: number; now?: (() => number) | undefined })
  : Promise<boolean> {
  return run(transport, new MasterModeSession(remote), event => {
    const e = event as { type: string; ok?: boolean };
    return e.type === "master-mode" ? { done: e.ok === true } : undefined;
  }, options);
}
