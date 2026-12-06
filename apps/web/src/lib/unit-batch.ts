import type { ByteTransport } from "@o-tid/device-transport";
import { toCsv } from "@o-tid/domain";
import {
  AIR_PLUS_CONTROL, airPlusIncomplete, airPlusOf, StationMode, type StationReport, type StationSystemData, type StationWritePlan,
  type StationWriteReport
} from "@o-tid/sportident";
import { deviceAttention, type DeviceAttention } from "./club-device-check";
import { readStation, StationReadError, writeStation, type StationReadProblem, type TrafficEntry } from "./station-read-runner";
import { clockFromComputer, clockLeadMs, clockOffsetFromTraffic } from "./station-unit";

/**
 * Ägaren 2026-12-05: Kontrollera enheter i serie (klubbens sida). En enhet i taget läses i fjärrläge när operatören trycker
 * «Läs nästa enhet» (sessionen är kommando–svar; ingen avfrågning som kan störa enheterna). Seriens ändringar («Ställ klockan efter
 * datorn», AIR+ på/av, aktiv tid) bekräftas en gång och skrivs sedan till varje enhet som läses, i en skrivning; «Ändra
 * inställningar» skrivs bara efter en bekräftelse för den enheten. Varje skrivning kräver samma serienummer som utläsningen, läses
 * tillbaka och redovisas med före och efter.
 *
 * Ägaren 2026-12-06 (första provet med en riktig enhet, BSF9): backupminnet läses inte (antalet räknas ur pekaren; inga bricknummer i
 * råloggen), en NAK ger ett nytt försök (`StationWriteSession`), klockan ställs med delar av sekunden och halva svarstiden före och
 * läses tillbaka (rätt när felet är högst 0,2 s), och AIR+ skrivs bara för kontroll (0x70/0x71 som Config+; start och mål inte än).
 */
export interface ClockWrite {
  readonly ok: boolean;
  /** Klockans fel före och efter, sekunder (efter = null när den inte kunde läsas). */
  readonly beforeSeconds: number | null;
  readonly afterSeconds: number | null;
  readonly problem?: StationReadProblem | undefined;
}

/** Klockan räknas som ställd när felet efteråt är högst så här många sekunder (ägaren 2026-12-06; Config+ nådde 0,05 s). */
export const CLOCK_SET_TOLERANCE_S = 0.2;

/** Inställningarna som kan skrivas: kod, läge (AIR+ bara för kontroll) och aktiv tid i minuter. */
export interface UnitSettings { readonly code: number; readonly mode: number; readonly activeMinutes: number }
export type SettingsPlan = { readonly code?: number | undefined; readonly mode?: StationWritePlan["mode"]; readonly activeMinutes?: number | undefined };

export interface ConfigWrite {
  readonly ok: boolean;
  readonly before: UnitSettings;
  readonly after?: UnitSettings | undefined;
  readonly planned: SettingsPlan;
  /** Varje del som planen sa (sant när den inte skulle ändras); läget också med 0x70 som avsett. */
  readonly checks?: { readonly code: boolean; readonly mode: boolean; readonly active: boolean } | undefined;
  readonly problem?: StationReadProblem | undefined;
  /** Systemdata efter skrivningen (sparas i registret). */
  readonly system?: StationSystemData | undefined;
  /** Klockan, när den ställdes i samma skrivning. */
  readonly clockWrite?: ClockWrite | undefined;
}

/** Seriens ändringar, valda och bekräftade före serien; allt av som förval. Kod och läge ingår aldrig (bara per enhet). */
export interface BatchOptions {
  readonly setClock: boolean;
  /** AIR+ på (true) eller av (false), bara för kontroll; undefined = ändra inte. */
  readonly airPlus?: boolean | undefined;
  readonly activeMinutes?: number | undefined;
}

/** Något ska skrivas i serien. */
export const batchWrites = (options: BatchOptions) => options.setClock || options.airPlus !== undefined || options.activeMinutes !== undefined;

/**
 * Ägaren 2026-12-06: aktiv tid som föreslås med AIR+ (12 h, SPORTident Config+); beröringsfria stämplingar förlänger inte enhetens
 * vakna tid, bara en direktstämpling (SPORTident UK, «Managing an Orienteering Event with Mixed Punching»).
 */
export const AIR_PLUS_ACTIVE_MINUTES = 12 * 60;

/** Varför AIR+ inte skrevs: start eller mål (inte provat), ett äldre beacon-läge (0x12–0x15), eller ett läge utan AIR+. */
export type AirSkip = "start-finish" | "other-beacon" | "no-air";

export interface UnitCheck {
  readonly report: StationReport;
  /** Systemdata som sparas: efter skrivningen om något skrevs, annars utläsningen. */
  readonly system: StationSystemData;
  readonly readAt: number;
  /** Klockans fel nu (efter ställningen om den gjordes), sekunder, eller null. */
  readonly clockSeconds: number | null;
  /** Seriens ändringar som gällde när enheten lästes. */
  readonly series: BatchOptions;
  readonly clockWrite?: ClockWrite | undefined;
  /** AIR+ och aktiv tid ur seriens ändringar (bara det som skulle ändras). */
  readonly settings?: ConfigWrite | undefined;
  readonly airSkip?: AirSkip | undefined;
}

interface RunOptions { readonly traffic: TrafficEntry[]; readonly timeoutMs?: number | undefined; readonly now?: (() => number) | undefined }

const runOptions = (options: RunOptions) => ({ remote: true, traffic: options.traffic,
  ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}), ...(options.now ? { now: options.now } : {}) });
const problemOf = (error: unknown): StationReadProblem => error instanceof StationReadError ? error.problem : "transport";
const settingsOf = (system: StationSystemData): UnitSettings => ({ code: system.code, mode: system.mode, activeMinutes: system.activeMinutes });
const clockOk = (seconds: number | null) => seconds !== null && Math.abs(seconds) <= CLOCK_SET_TOLERANCE_S;

/**
 * AIR+ på eller av för ett läge: läget att skriva, `null` när det redan är som valt, eller varför det inte skrivs. Bara kontroll
 * (0x02 ↔ 0x32); det ofullständiga läget (0x32 med 0x70 bit 0x08 kvar) skrivs om till ett helt.
 */
export function airPlusPlan(system: Pick<StationSystemData, "mode" | "flags70">, on: boolean): { mode: NonNullable<SettingsPlan["mode"]> | null } | { skip: AirSkip } {
  const { mode } = system;
  if (mode === StationMode.CONTROL) return { mode: on ? AIR_PLUS_CONTROL : null };
  if (mode === AIR_PLUS_CONTROL) return { mode: on && !airPlusIncomplete(system) ? null : on ? AIR_PLUS_CONTROL : StationMode.CONTROL };
  if (mode === StationMode.START || mode === StationMode.FINISH || mode === 0x33 || mode === 0x34) return { skip: "start-finish" };
  return { skip: airPlusOf(mode) ? "other-beacon" : "no-air" };
}

/** Planen för seriens ändringar för en enhet: bara det som ändras (klockan ställs alltid när den valts). */
export function batchPlan(system: StationSystemData, options: BatchOptions): { plan: SettingsPlan; airSkip?: AirSkip } {
  const air = options.airPlus === undefined ? undefined : airPlusPlan(system, options.airPlus);
  return { plan: { ...(air && "mode" in air && air.mode !== null ? { mode: air.mode } : {}),
    ...(options.activeMinutes !== undefined && options.activeMinutes !== system.activeMinutes ? { activeMinutes: options.activeMinutes } : {}) },
  ...(air && "skip" in air ? { airSkip: air.skip } : {}) };
}

/** Skrivningen och återläsningen redovisad med sessionens kontroller (exakt samma värden, 0x70 som avsett). */
function settingsResult(report: StationWriteReport, planned: SettingsPlan): ConfigWrite {
  const checks = { code: report.codeOk, mode: report.modeOk, active: report.activeOk };
  return { ok: checks.code && checks.mode && checks.active, checks, before: settingsOf(report.before), after: settingsOf(report.after), planned,
    system: report.after };
}

/** Klockan att ställa: datorns tid nu plus halva svarstiden för den senaste GET_TIME (enkel väg till enheten). */
const timeNow = (now: () => number, traffic: readonly TrafficEntry[]) => () => clockFromComputer(new Date(now() + clockLeadMs(traffic)));

/**
 * Läser enheten mot huvudstationen (utan backupminnet) och skriver seriens ändringar i en skrivning (klocka, AIR+, aktiv tid), som
 * läses tillbaka. Kastar `StationReadError` när utläsningen inte gick.
 */
export async function checkUnit(transport: ByteTransport, options: RunOptions & BatchOptions): Promise<UnitCheck> {
  const now = options.now ?? Date.now;
  const series: BatchOptions = { setClock: options.setClock, ...(options.airPlus !== undefined ? { airPlus: options.airPlus } : {}),
    ...(options.activeMinutes !== undefined ? { activeMinutes: options.activeMinutes } : {}) };
  const { report } = await readStation(transport, { ...runOptions(options), backup: false });
  const readAt = now();
  const before = report.clock ? clockOffsetFromTraffic(report.clock, options.traffic, readAt) : null;
  const { plan, airSkip } = batchPlan(report.system, series);
  const settingsPlanned = plan.mode !== undefined || plan.activeMinutes !== undefined;
  // Ägaren 2026-12-06 («Redan rätt»): klockan som redan går rätt inom 0,2 s ställs inte.
  const setClock = series.setClock && !clockOk(before);
  const base = { report, readAt, series, ...(airSkip ? { airSkip } : {}) };
  if (!setClock && !settingsPlanned) return { ...base, system: report.system, clockSeconds: before };
  try {
    const written = await writeStation(transport, { ...plan, ...(setClock ? { timeNow: timeNow(now, options.traffic) } : {}),
      expectSerial: report.system.serialNumber }, runOptions(options));
    const after = written.clockAfter ? clockOffsetFromTraffic(written.clockAfter, options.traffic, now()) : null;
    return { ...base, system: written.after, clockSeconds: setClock ? after : after ?? before,
      ...(setClock ? { clockWrite: { ok: clockOk(after), beforeSeconds: before, afterSeconds: after } } : {}),
      ...(settingsPlanned ? { settings: settingsResult(written, plan) } : {}) };
  } catch (error) {
    const problem = problemOf(error);
    return { ...base, system: report.system, clockSeconds: before,
      ...(setClock ? { clockWrite: { ok: false, beforeSeconds: before, afterSeconds: null, problem } } : {}),
      ...(settingsPlanned ? { settings: { ok: false, before: settingsOf(report.system), planned: plan, problem } } : {}) };
  }
}

/**
 * Skriver kod, läge (AIR+ bara för kontroll), aktiv tid och/eller klockan (ägaren 2026-12-06: «Ställ klockan efter datorn» också per
 * enhet) till enheten med serienumret; läser tillbaka. Ger aldrig ett tyst misslyckande.
 */
export async function configureUnit(transport: ByteTransport, serial: number, current: UnitSettings, planned: SettingsPlan,
  options: RunOptions & { setClock?: boolean | undefined; clockBefore?: number | null | undefined }): Promise<ConfigWrite> {
  const now = options.now ?? Date.now;
  const beforeSeconds = options.clockBefore ?? null;
  try {
    const report = await writeStation(transport, { ...planned, ...(options.setClock ? { timeNow: timeNow(now, options.traffic) } : {}),
      expectSerial: serial }, runOptions(options));
    const result = settingsResult(report, planned);
    if (!options.setClock) return result;
    const after = report.clockAfter ? clockOffsetFromTraffic(report.clockAfter, options.traffic, now()) : null;
    const clockWrite = { ok: clockOk(after), beforeSeconds, afterSeconds: after };
    return { ...result, ok: result.ok && clockWrite.ok, clockWrite };
  } catch (error) {
    const problem = problemOf(error);
    return { ok: false, before: current, planned, problem,
      ...(options.setClock ? { clockWrite: { ok: false, beforeSeconds, afterSeconds: null, problem } } : {}) };
  }
}

/** En rad i «Klar – ändrat: …»: vad seriens ändring blev för enheten. */
export type UnitChange =
  | { readonly kind: "clock"; readonly state: "changed" | "already" | "failed"; readonly afterSeconds: number | null }
  | { readonly kind: "air"; readonly on: boolean; readonly state: "changed" | "already" | "skipped" | "failed"; readonly skip?: AirSkip | undefined }
  | { readonly kind: "active"; readonly minutes: number; readonly state: "changed" | "already" | "failed" };

/** Seriens ändringar för en utläst enhet: AIR+, aktiv tid, sedan klockan. */
export function unitChanges(check: UnitCheck): UnitChange[] {
  const { series, settings, clockWrite } = check;
  const planned = settings?.planned;
  const checks = settings?.checks;
  const changes: UnitChange[] = [];
  if (series.airPlus !== undefined) {
    const state = check.airSkip ? "skipped" : planned?.mode === undefined ? "already" : checks?.mode ? "changed" : "failed";
    changes.push({ kind: "air", on: series.airPlus, state, ...(check.airSkip ? { skip: check.airSkip } : {}) });
  }
  if (series.activeMinutes !== undefined) {
    const state = planned?.activeMinutes === undefined ? "already" : checks?.active ? "changed" : "failed";
    changes.push({ kind: "active", minutes: series.activeMinutes, state });
  }
  if (series.setClock) {
    changes.push(clockWrite ? { kind: "clock", state: clockWrite.ok ? "changed" : "failed", afterSeconds: clockWrite.afterSeconds }
      : { kind: "clock", state: "already", afterSeconds: check.clockSeconds });
  }
  return changes;
}

/** Utfallet för en enhet i serien: klar (något ändrat, eller bara läst), redan rätt (seriens ändringar behövdes inte) eller fel. */
export type UnitOutcome = "done" | "already" | "failed";
export function unitOutcome(check: UnitCheck): UnitOutcome {
  const changes = unitChanges(check);
  if (changes.some(change => change.state === "failed")) return "failed";
  return changes.length > 0 && changes.every(change => change.state === "already" || change.state === "skipped") ? "already" : "done";
}

/** Sammanställningen: antal klara, redan rätt och fel (läsfel räknas som fel), och koderna för felen. */
export function batchSummary(state: BatchState): { done: number; already: number; failed: number; failedCodes: number[] } {
  const summary = { done: 0, already: 0, failed: 0, failedCodes: [] as number[] };
  for (const item of state.items) {
    const outcome = itemOutcome(item);
    summary[outcome] += 1;
    if (outcome === "failed" && item.kind === "unit") summary.failedCodes.push(item.check.system.code);
  }
  return summary;
}

export type BatchAttention = DeviceAttention | "air-incomplete" | "clock-not-set" | "settings-failed" | "config-failed" | "not-saved" | "read-error";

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
        // Klockan ställd per enhet: klockans fel och beskedet gäller från nu (ett tidigare «Klockan ställdes inte» försvinner).
        const clock = action.write.clockWrite;
        return { ...item, config: action.write, check: { ...item.check, ...(action.write.system ? { system: action.write.system } : {}),
          ...(clock && clock.afterSeconds !== null ? { clockSeconds: clock.afterSeconds } : {}), ...(clock ? { clockWrite: clock } : {}) } };
      }) };
  }
}

/** Det som behöver åtgärd för en rad i serien. */
export function itemAttention(item: BatchItem): BatchAttention[] {
  if (item.kind === "failed") return ["read-error"];
  const { check } = item;
  return [
    ...deviceAttention({ batteryDate: check.system.batteryDate, model: check.system.model, mode: check.system.mode,
      batteryRemaining: check.system.batteryRemaining, clockOffsetMs: check.clockSeconds === null ? null : check.clockSeconds * 1000 }, check.readAt),
    ...(airPlusIncomplete(check.system) ? ["air-incomplete" as const] : []),
    ...(check.clockWrite && !check.clockWrite.ok ? ["clock-not-set" as const] : []),
    ...(check.settings && !check.settings.ok ? ["settings-failed" as const] : []),
    ...(item.config && !item.config.ok ? ["config-failed" as const] : []),
    ...(item.saved === false ? ["not-saved" as const] : [])
  ];
}

/** Listan i serien: det som behöver åtgärd överst, annars senast först. */
export function batchList(state: BatchState): BatchItem[] {
  return [...state.items].sort((a, b) => Number(itemAttention(b).length > 0) - Number(itemAttention(a).length > 0) || b.at - a.at);
}

/** Utfallet för en rad (läsfel och ändringar per enhet som inte gick fram räknas som fel). */
export const itemOutcome = (item: BatchItem): UnitOutcome =>
  item.kind === "failed" || (item.config && !item.config.ok) ? "failed" : unitOutcome(item.check);

/** CSV för serien (`toCsv`): fel överst, sedan senast först; tid i datorns tidszon. */
export function batchCsv(state: BatchState, text: { header: readonly string[]; outcome: Record<UnitOutcome, string>;
  changes: (item: BatchItem) => string; attention: (item: BatchItem) => string }): string {
  const time = (at: number) => new Date(at).toLocaleTimeString("sv-SE");
  const rows = [...batchList(state)].sort((a, b) => Number(itemOutcome(b) === "failed") - Number(itemOutcome(a) === "failed"));
  return toCsv(text.header, rows.map(item => [item.kind === "unit" ? item.check.system.code : null, item.kind === "unit" ? item.serial : null,
    time(item.at), text.outcome[itemOutcome(item)], text.changes(item), text.attention(item)]));
}

/** Antal enheter (olika serienummer) som kontrollerats i serien. */
export const batchCount = (state: BatchState) => state.items.filter(item => item.kind === "unit").length;
