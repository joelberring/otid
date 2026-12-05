import type { ByteTransport } from "@o-tid/device-transport";
import type { StationReport, StationSystemData, StationWritePlan } from "@o-tid/sportident";
import { CLOCK_ATTENTION_MS, deviceAttention, type DeviceAttention } from "./club-device-check";
import { readStation, StationReadError, writeStation, type StationReadProblem, type TrafficEntry } from "./station-read-runner";
import { clockFromComputer, clockOffset } from "./station-unit";

/**
 * Ägaren 2026-12-05: Kontrollera enheter i serie (klubbens sida). En enhet i taget läses i fjärrläge när operatören trycker
 * «Läs nästa enhet» (sessionen är kommando–svar; ingen avfrågning som kan störa enheterna). Valet «Ställ klockan efter datorn»
 * skriver klockan till varje enhet som läses; «Ändra kod/läge» skrivs bara efter en bekräftelse för den enheten. Varje skrivning
 * kräver samma serienummer som utläsningen, läses tillbaka och redovisas med före och efter.
 */
export interface ClockWrite {
  readonly ok: boolean;
  /** Klockans fel före och efter, sekunder (efter = null när den inte kunde läsas). */
  readonly beforeSeconds: number | null;
  readonly afterSeconds: number | null;
  readonly problem?: StationReadProblem | undefined;
}

export interface ConfigWrite {
  readonly ok: boolean;
  readonly before: { readonly code: number; readonly mode: number };
  readonly after?: { readonly code: number; readonly mode: number } | undefined;
  readonly planned: { readonly code?: number | undefined; readonly mode?: number | undefined };
  readonly problem?: StationReadProblem | undefined;
  /** Systemdata efter skrivningen (sparas i registret). */
  readonly system?: StationSystemData | undefined;
}

export interface UnitCheck {
  readonly report: StationReport;
  /** Systemdata som sparas: efter klockan om den ställdes, annars utläsningen. */
  readonly system: StationSystemData;
  readonly readAt: number;
  /** Klockans fel nu (efter ställningen om den gjordes), sekunder, eller null. */
  readonly clockSeconds: number | null;
  readonly clockWrite?: ClockWrite | undefined;
}

interface RunOptions { readonly traffic: TrafficEntry[]; readonly timeoutMs?: number | undefined; readonly now?: (() => number) | undefined }

const runOptions = (options: RunOptions) => ({ remote: true, traffic: options.traffic,
  ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}) });
const problemOf = (error: unknown): StationReadProblem => error instanceof StationReadError ? error.problem : "transport";

/** Läser enheten mot huvudstationen och ställer (valt) klockan. Kastar `StationReadError` när utläsningen inte gick. */
export async function checkUnit(transport: ByteTransport, options: RunOptions & { setClock: boolean }): Promise<UnitCheck> {
  const now = options.now ?? Date.now;
  const { report } = await readStation(transport, runOptions(options));
  const readAt = now();
  const before = report.clock ? clockOffset(report.clock, readAt) : null;
  if (!options.setClock) return { report, system: report.system, readAt, clockSeconds: before };
  try {
    const written = await writeStation(transport, { time: clockFromComputer(new Date(now())), expectSerial: report.system.serialNumber },
      runOptions(options));
    const after = written.clockAfter ? clockOffset(written.clockAfter, now()) : null;
    const ok = after !== null && Math.abs(after) * 1000 <= CLOCK_ATTENTION_MS;
    return { report, system: written.after, readAt, clockSeconds: after, clockWrite: { ok, beforeSeconds: before, afterSeconds: after } };
  } catch (error) {
    return { report, system: report.system, readAt, clockSeconds: before,
      clockWrite: { ok: false, beforeSeconds: before, afterSeconds: null, problem: problemOf(error) } };
  }
}

/** Skriver kod och/eller läge till enheten med serienumret; läser tillbaka. Ger aldrig ett tyst misslyckande. */
export async function configureUnit(transport: ByteTransport, serial: number, current: { code: number; mode: number },
  planned: { code?: number | undefined; mode?: StationWritePlan["mode"] }, options: RunOptions): Promise<ConfigWrite> {
  try {
    const report = await writeStation(transport, { ...planned, expectSerial: serial }, runOptions(options));
    return { ok: report.codeOk && report.modeOk, before: { code: report.before.code, mode: report.before.mode },
      after: { code: report.after.code, mode: report.after.mode }, planned, system: report.after };
  } catch (error) {
    return { ok: false, before: current, planned, problem: problemOf(error) };
  }
}

export type BatchAttention = DeviceAttention | "clock-not-set" | "config-failed" | "not-saved" | "read-error";

export type BatchItem =
  | { readonly kind: "unit"; readonly serial: number; readonly check: UnitCheck; readonly times: number; readonly config?: ConfigWrite | undefined;
      readonly saved?: boolean | undefined; readonly at: number }
  | { readonly kind: "failed"; readonly id: number; readonly problem: StationReadProblem; readonly at: number };

export interface BatchState {
  readonly items: readonly BatchItem[];
  /** Det som visas stort: senaste enheten, ett läsfel som väntar på «Försök igen» eller «Hoppa över», eller inget. */
  readonly current?: { readonly kind: "unit"; readonly serial: number } | { readonly kind: "failed"; readonly id: number } | undefined;
  readonly nextId: number;
}

export type BatchAction =
  | { readonly type: "checked"; readonly check: UnitCheck }
  | { readonly type: "failed"; readonly problem: StationReadProblem; readonly at: number }
  | { readonly type: "skip" }
  | { readonly type: "saved"; readonly serial: number; readonly ok: boolean }
  | { readonly type: "configured"; readonly serial: number; readonly write: ConfigWrite };

export const emptyBatch: BatchState = { items: [], nextId: 1 };

/**
 * Serieläget som ren tillståndsmaskin. Samma enhet två gånger uppdaterar sin rad (räknas en gång); ett läsfel ligger kvar som
 * aktuellt tills nästa utläsning lyckas (då försvinner det) eller operatören hoppar över (då står det kvar i listan).
 */
export function batchReducer(state: BatchState, action: BatchAction): BatchState {
  const current = state.current;
  const pendingFailure = current?.kind === "failed" ? current.id : undefined;
  const withoutPending = state.items.filter(item => item.kind !== "failed" || item.id !== pendingFailure);
  switch (action.type) {
    case "checked": {
      const serial = action.check.system.serialNumber;
      const previous = withoutPending.find(item => item.kind === "unit" && item.serial === serial);
      const item: BatchItem = { kind: "unit", serial, check: action.check, times: previous?.kind === "unit" ? previous.times + 1 : 1, at: action.check.readAt };
      return { ...state, items: [item, ...withoutPending.filter(other => other !== previous)], current: { kind: "unit", serial } };
    }
    case "failed": {
      const item: BatchItem = { kind: "failed", id: state.nextId, problem: action.problem, at: action.at };
      return { items: [item, ...withoutPending], current: { kind: "failed", id: state.nextId }, nextId: state.nextId + 1 };
    }
    case "skip":
      return pendingFailure === undefined ? state : { ...state, current: undefined };
    case "saved":
    case "configured":
      return { ...state, items: state.items.map(item => {
        if (item.kind !== "unit" || item.serial !== action.serial) return item;
        if (action.type === "saved") return { ...item, saved: action.ok };
        return { ...item, config: action.write,
          ...(action.write.system ? { check: { ...item.check, system: action.write.system } } : {}) };
      }) };
  }
}

/** Det som behöver åtgärd för en rad i serien. */
export function itemAttention(item: BatchItem): BatchAttention[] {
  if (item.kind === "failed") return ["read-error"];
  const { check } = item;
  return [
    ...deviceAttention({ batteryDate: check.system.batteryDate, clockOffsetMs: check.clockSeconds === null ? null : check.clockSeconds * 1000 }, check.readAt),
    ...(check.clockWrite && !check.clockWrite.ok ? ["clock-not-set" as const] : []),
    ...(item.config && !item.config.ok ? ["config-failed" as const] : []),
    ...(item.saved === false ? ["not-saved" as const] : [])
  ];
}

/** Listan i serien: det som behöver åtgärd överst, annars senast först. */
export function batchList(state: BatchState): BatchItem[] {
  return [...state.items].sort((a, b) => Number(itemAttention(b).length > 0) - Number(itemAttention(a).length > 0) || b.at - a.at);
}

/** Antal enheter (olika serienummer) som kontrollerats i serien. */
export const batchCount = (state: BatchState) => state.items.filter(item => item.kind === "unit").length;
