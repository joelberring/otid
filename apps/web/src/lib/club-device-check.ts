import type { ClubDeviceStatus, ClubDeviceView } from "@o-tid/contracts";
import { toCsv } from "@o-tid/domain";
import { airPlusOf } from "@o-tid/sportident";

/**
 * Ägaren 2026-12-05: klubbens enhetsregister inför en tävling, utan React. Vilka enheter som behöver åtgärd (batteriet,
 * klockan, statusen), filtren i listan och CSV-filen. Samma regler i fliken Enheter och på sidan Kontrollera enheter.
 */
const YEAR_MS = 365.25 * 24 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
/** Äldre batteri än så här markeras (BSF8 3–5 år; regeln från fliken Enheter 2026-11-08). */
export const OLD_BATTERY_YEARS = 5;
/** Klockan räknas som fel när den skiljer mer än så här från datorn (under 2 s visas «stämde»). */
export const CLOCK_ATTENTION_MS = 2000;

export type DeviceAttention = "battery" | "clock" | "broken";

/** Batteriets ålder i år från bytesdatumet, eller undefined. */
export function batteryYears(batteryDate: string | null, now: number): number | undefined {
  return batteryDate ? (now - Date.parse(`${batteryDate}T00:00:00Z`)) / YEAR_MS : undefined;
}

export function deviceAttention(device: Pick<ClubDeviceView, "batteryDate" | "clockOffsetMs"> & { status?: ClubDeviceStatus | undefined },
  now: number): DeviceAttention[] {
  const years = batteryYears(device.batteryDate, now);
  return [
    ...(years !== undefined && years > OLD_BATTERY_YEARS ? ["battery" as const] : []),
    ...(device.clockOffsetMs !== null && Math.abs(device.clockOffsetMs) > CLOCK_ATTENTION_MS ? ["clock" as const] : []),
    ...(device.status === "BROKEN" ? ["broken" as const] : [])
  ];
}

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
    && (!filter.needsAction || deviceAttention(device, now).length > 0))
    .sort((a, b) => (a.code ?? 1e6) - (b.code ?? 1e6) || a.serialNumber - b.serialNumber);
}

export interface DeviceCsvTexts {
  readonly header: readonly string[];
  readonly modes: Record<number, string>;
  readonly statuses: Record<ClubDeviceStatus, string>;
  readonly attention: Record<DeviceAttention, string>;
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
      text.airPlus(deviceAirPlus(device.mode)), device.activeMinutes, device.clockOffsetMs === null ? null : Math.round(device.clockOffsetMs / 1000), device.backupCount, time(device.lastReadAt), device.lastReadBy,
      deviceAttention(device, now).map(reason => text.attention[reason]).join(", "), device.note];
  }));
}
