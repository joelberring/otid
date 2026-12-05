import type { ClubDeviceRecord } from "@o-tid/contracts";
import { StationMode, type StationClock, type StationSystemData, type StationWritePlan } from "@o-tid/sportident";
import type { TrafficEntry } from "./station-read-runner";

/**
 * Ägaren 2026-11-08 och 2026-12-05: det som sidan Läs ut enheter (tävlingen) och sidan Kontrollera enheter (klubben) delar,
 * utan React: klockans avvikelse, lägets namn, klockan att ställa och råloggen. Protokollet finns bara i `@o-tid/sportident`
 * och körs med `station-read-runner`.
 */

/** Enhetens klocka minus datorns, sekunder (samma dygn). */
export function clockOffset(clock: StationClock, at: number): number {
  const now = new Date(at);
  return clock.secondsOfDay + clock.milliseconds / 1000 - (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000);
}

/** Lägets nyckel i texterna (`modes`), eller undefined för ett okänt läge. */
export const modeName = (mode: number): string | undefined => ({ [StationMode.CONTROL]: "CONTROL", [StationMode.START]: "START",
  [StationMode.FINISH]: "FINISH", [StationMode.CLEAR]: "CLEAR", [StationMode.CHECK]: "CHECK", [StationMode.READOUT]: "READOUT" } as Record<number, string>)[mode];

/** Klockan att ställa: datorns lokala tid nu (den tid det blir när kommandot når enheten). */
export function clockFromComputer(now: Date): NonNullable<StationWritePlan["time"]> {
  return { clock: { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(),
    secondsOfDay: now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds(), milliseconds: now.getMilliseconds() }, dayOfWeek: now.getDay() };
}

/** Det som sparas i klubbens enhetsregister efter en utläsning eller inställning. */
export function deviceRecord(system: StationSystemData, extra: { backupCount: number | null; clockOffsetMs: number | null })
  : ClubDeviceRecord & { formatVersion: 1 } {
  return { formatVersion: 1, serialNumber: system.serialNumber, model: system.model,
    firmware: system.firmware.slice(0, 20), code: system.code, mode: system.mode, batteryDate: system.batteryDate,
    batteryCapacityRaw: system.batteryCapacityRaw, memoryKb: system.memoryKb, backupCount: extra.backupCount,
    clockOffsetMs: extra.clockOffsetMs === null ? null : Math.max(-2e9, Math.min(2e9, Math.round(extra.clockOffsetMs))) };
}

/** Råloggen som JSON (tid, riktning, hex; inga namn). */
export const rawLogJson = (traffic: readonly TrafficEntry[]) => JSON.stringify({ formatVersion: 1, kind: "o-tid-station-read", traffic }, null, 1);

export function download(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
