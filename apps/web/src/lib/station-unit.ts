import type { ClubDeviceRecord } from "@o-tid/contracts";
import { stationModeName, type StationClock, type StationSystemData, type StationWritePlan } from "@o-tid/sportident";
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

/**
 * Ägaren 2026-12-06 (klockan exakt): den senaste GET_TIME-frågan (0xF7) i trafiken och när svaret började komma, ms. Enhetens klocka
 * jämförs med datorns mitt emellan (halva svarstiden), och klockan som ställs skickas så mycket före (`clockLeadMs`).
 */
export function lastClockExchange(traffic: readonly TrafficEntry[]): { sentAt: number; receivedAt: number } | undefined {
  for (let index = traffic.length - 1; index >= 0; index -= 1) {
    const entry = traffic[index]!;
    if (entry.direction !== "out" || !entry.hex.startsWith("ff 02 f7")) continue;
    const reply = traffic.slice(index + 1).find(next => next.direction === "in" && next.hex !== "");
    return reply ? { sentAt: entry.at, receivedAt: reply.at } : undefined;
  }
  return undefined;
}

/** Enhetens klocka minus datorns vid svaret, sekunder, räknat mitt i frågan om den finns i trafiken. */
export function clockOffsetFromTraffic(clock: StationClock, traffic: readonly TrafficEntry[], fallbackAt: number): number {
  const exchange = lastClockExchange(traffic);
  return clockOffset(clock, exchange ? (exchange.sentAt + exchange.receivedAt) / 2 : fallbackAt);
}

/** Hur långt före klockan ska skickas: halva svarstiden för den senaste GET_TIME (enkel väg till enheten), högst 1 s. */
export function clockLeadMs(traffic: readonly TrafficEntry[]): number {
  const exchange = lastClockExchange(traffic);
  return exchange ? Math.min(1000, Math.max(0, (exchange.receivedAt - exchange.sentAt) / 2)) : 0;
}

/** Lägets nyckel i texterna (`modes`), eller undefined för ett okänt läge. */
export const modeName = (mode: number): string | undefined => stationModeName(mode) ?? undefined;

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
    clockOffsetMs: extra.clockOffsetMs === null ? null : Math.max(-2e9, Math.min(2e9, Math.round(extra.clockOffsetMs))),
    activeMinutes: system.activeMinutes, batteryUsedRaw: system.batteryUsedRaw };
}

/** Råloggen som JSON (tid, riktning, hex; inga namn). */
export const rawLogJson = (traffic: readonly TrafficEntry[], polls?: { polls: number; absent: number }) =>
  JSON.stringify({ formatVersion: 1, kind: "o-tid-station-read", traffic, ...(polls ? { polls } : {}) }, null, 1);

export function download(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
