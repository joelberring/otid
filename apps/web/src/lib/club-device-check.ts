import type { ClubDeviceStatus, ClubDeviceView } from "@o-tid/contracts";
import { toCsv } from "@o-tid/domain";
import { airPlusOf, batteryEstimate, stationModeName } from "@o-tid/sportident";

/**
 * Ägaren 2026-12-05: klubbens enhetsregister inför en tävling, utan React. Vilka enheter som behöver åtgärd (batteriet,
 * klockan, statusen), filtren i listan och CSV-filen. Samma regler i fliken Enheter och på sidan Kontrollera enheter.
 */
const YEAR_MS = 365.25 * 24 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
/** Klockan räknas som fel när den skiljer mer än så här från datorn (under 2 s visas «stämde»). */
export const CLOCK_ATTENTION_MS = 2000;

export type DeviceAttention = "battery" | "clock" | "broken" | "mode";

/** Batteriets ålder i år från bytesdatumet, eller undefined. */
export function batteryYears(batteryDate: string | null, now: number): number | undefined {
  return batteryDate ? (now - Date.parse(`${batteryDate}T00:00:00Z`)) / YEAR_MS : undefined;
}

/**
 * Ägaren 2026-12-06: batteriets besked i klartext. Två grunder, den sämsta gäller: andelen kvar (räknaren 0x34–0x37 mot kapaciteten
 * 0x19–0x1A, verifierad mot Config+ på en BSF9 2026-12-06) och åldern från bytesdatumet mot modellens väntade livslängd (texten i fliken
 * Enheter sedan 2026-11-08: SPORTident räknar med 3–5 år för BSF8 och 4–7 år för BSF7). «Byt batteriet» under 20 % kvar eller efter
 * den övre åldern; «Planera byte» under 40 % kvar eller efter den lägre; annars «Batteri OK». Andra och okända modeller räknas som BSF8.
 */
export type BatteryVerdict = "ok" | "plan" | "replace" | "unknown";
export const BATTERY_REPLACE_BELOW = 0.2;
export const BATTERY_PLAN_BELOW = 0.4;
export interface BatteryRule {
  readonly basis: "BSF7" | "BSF8";
  readonly planYears: number;
  readonly replaceYears: number;
  /** Modellen är inte BSF7/BSF8-familjen: `unknown` = okänd modell, `other` = känd men utan egna siffror (som BSF9). */
  readonly assumed?: "unknown" | "other" | undefined;
}
const BSF8_RULE = { basis: "BSF8", planYears: 3, replaceYears: 5 } as const;
const BSF7_RULE = { basis: "BSF7", planYears: 4, replaceYears: 7 } as const;

/** Regeln för modellen (namnet ur `STATION_MODELS`, eller null för en okänd modell). */
export function batteryRule(model: string | null | undefined): BatteryRule {
  if (!model) return { ...BSF8_RULE, assumed: "unknown" };
  if (/^BS[FM]?7|^BS7/.test(model)) return BSF7_RULE;
  if (/^BS[FM]?8|^BS8/.test(model)) return BSF8_RULE;
  return { ...BSF8_RULE, assumed: "other" };
}

/** Andelen kvar (0–1) för en rad i registret, eller null (`batteryEstimate`). */
export const deviceBatteryRemaining = (device: Pick<ClubDeviceView, "batteryCapacityRaw" | "batteryUsedRaw">): number | null =>
  device.batteryCapacityRaw === null || device.batteryUsedRaw === null ? null : batteryEstimate(device.batteryCapacityRaw, device.batteryUsedRaw).remaining;

export function batteryVerdict(batteryDate: string | null, model: string | null | undefined, now: number, remaining: number | null = null)
  : { verdict: BatteryVerdict; years?: number | undefined; remaining: number | null; rule: BatteryRule } {
  const rule = batteryRule(model);
  const age = batteryYears(batteryDate, now);
  const years = age !== undefined && Number.isFinite(age) ? age : undefined;
  if (years === undefined && remaining === null) return { verdict: "unknown", remaining, rule };
  const replace = (remaining !== null && remaining < BATTERY_REPLACE_BELOW) || (years !== undefined && years >= rule.replaceYears);
  const plan = (remaining !== null && remaining < BATTERY_PLAN_BELOW) || (years !== undefined && years >= rule.planYears);
  return { verdict: replace ? "replace" : plan ? "plan" : "ok", years, remaining, rule };
}

/**
 * Det som behöver åtgärd: batteriet ska bytas (`batteryVerdict`), klockan går mer än 2 s fel, statusen trasig, och (ägaren
 * 2026-12-06) ett läge som inte har något namn (`stationModeName`): enheten ska ställas in i Config+.
 */
export function deviceAttention(device: Pick<ClubDeviceView, "batteryDate" | "clockOffsetMs"> & { status?: ClubDeviceStatus | undefined;
  model?: string | null | undefined; mode?: number | null | undefined; batteryRemaining?: number | null | undefined }, now: number): DeviceAttention[] {
  return [
    ...(batteryVerdict(device.batteryDate, device.model, now, device.batteryRemaining ?? null).verdict === "replace" ? ["battery" as const] : []),
    ...(device.clockOffsetMs !== null && Math.abs(device.clockOffsetMs) > CLOCK_ATTENTION_MS ? ["clock" as const] : []),
    ...(device.status === "BROKEN" ? ["broken" as const] : []),
    ...(device.mode !== null && device.mode !== undefined && stationModeName(device.mode) === null ? ["mode" as const] : [])
  ];
}

/** Det som behöver åtgärd för en rad i registret (batteriet också efter andelen kvar). */
export const registerAttention = (device: ClubDeviceView, now: number) => deviceAttention({ ...device, batteryRemaining: deviceBatteryRemaining(device) }, now);

/** Aktiv tid som «4 h», «12 h 5 min» eller «45 min». */
export function formatActive(minutes: number | null): string {
  if (minutes === null) return "–";
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours > 0 ? `${hours} h` : "", rest > 0 || hours === 0 ? `${rest} min` : ""].filter(Boolean).join(" ");
}

/** AIR+ ur registrets läge: på, av eller null (läget saknas eller har ingen AIR+). */
export const deviceAirPlus = (mode: number | null): boolean | null => mode === null ? null : airPlusOf(mode);

/** Datumet (ÅÅÅÅ-MM-DD) i datorns tidszon. */
export function localDate(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Kontrollerad (utläst eller inställd) i dag, i datorns tidszon. */
export const checkedToday = (lastReadAt: string, now: number) => localDate(Date.parse(lastReadAt)) === localDate(now);

/** Förvalet för «Inte kontrollerade sedan»: för 14 dagar sedan. */
export const defaultSince = (now: number) => localDate(now - 14 * DAY_MS);

export interface DeviceFilter {
  /** Bara enheter som inte kontrollerats sedan början av den dagen (ÅÅÅÅ-MM-DD), eller alla. */
  readonly notCheckedSince?: string | undefined;
  readonly needsAction?: boolean | undefined;
}

/** Listan filtrerad och ordnad efter kod (utan kod sist), sedan serienummer. */
export function filterDevices(devices: readonly ClubDeviceView[], filter: DeviceFilter, now: number): ClubDeviceView[] {
  const since = filter.notCheckedSince && /^\d{4}-\d{2}-\d{2}$/.test(filter.notCheckedSince)
    ? new Date(`${filter.notCheckedSince}T00:00:00`).getTime() : undefined;
  return devices.filter(device => (since === undefined || Date.parse(device.lastReadAt) < since)
    && (!filter.needsAction || registerAttention(device, now).length > 0))
    .sort((a, b) => (a.code ?? 1e6) - (b.code ?? 1e6) || a.serialNumber - b.serialNumber);
}

/** Ordet för det som behöver åtgärd; klockan med sitt fel i hela sekunder. */
export function attentionLabel<R extends string>(reason: R, text: { readonly attention: Record<R, string>; readonly clockOff: (seconds: number) => string },
  clockOffsetMs: number | null): string {
  return reason === "clock" && clockOffsetMs !== null ? text.clockOff(Math.round(Math.abs(clockOffsetMs) / 100) / 10) : text.attention[reason];
}

/** Andelen kvar i hela procent, eller null. */
export const remainingPercent = (remaining: number | null) => remaining === null ? null : Math.round(remaining * 100);

export interface DeviceCsvTexts {
  readonly header: readonly string[];
  readonly modes: Record<number, string>;
  readonly statuses: Record<ClubDeviceStatus, string>;
  readonly attention: Record<DeviceAttention, string>;
  /** «Klockan går 6 s fel» (ägaren 2026-12-06: talet syns). */
  readonly clockOff: (seconds: number) => string;
  readonly airPlus: (on: boolean | null) => string;
}

/** CSV för Excel (`toCsv`): en rad per enhet i listans ordning; tider i datorns tidszon, batteriets ålder med en decimal. */
export function clubDevicesCsv(devices: readonly ClubDeviceView[], text: DeviceCsvTexts, now: number): string {
  const time = (iso: string) => { const at = Date.parse(iso); const date = new Date(at);
    return `${localDate(at)} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`; };
  return toCsv(text.header, devices.map(device => {
    const years = batteryYears(device.batteryDate, now);
    return [device.code, device.serialNumber, device.model, device.firmware, device.mode === null ? null : text.modes[device.mode] ?? device.mode,
      text.statuses[device.status], device.batteryDate, years === undefined ? null : years.toFixed(1), device.batteryCapacityRaw,
      remainingPercent(deviceBatteryRemaining(device)),
      text.airPlus(deviceAirPlus(device.mode)), device.activeMinutes, device.clockOffsetMs === null ? null : Math.round(device.clockOffsetMs / 1000), device.backupCount, time(device.lastReadAt), device.lastReadBy,
      registerAttention(device, now).map(reason => attentionLabel(reason, text, device.clockOffsetMs)).join(", "), device.note];
  }));
}
