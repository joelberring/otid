/**
 * Ägaren 2026-12-06 (enheternas klockor exakt): hur mycket datorns klocka går fel mot O-Tids server. Några frågor till `/api/time`;
 * den med kortast svarstid väljs, och serverns tid jämförs med datorns mitt i frågan. Utan React och utan nät här (frågan ges in).
 */
export interface ClockSample { readonly sentAt: number; readonly receivedAt: number; readonly serverTimeMs: number }

/** Datorns klocka varnas när den skiljer mer än så här från serverns (sekunder). */
export const COMPUTER_CLOCK_WARNING_S = 0.5;
/** Svar som tog längre än så här säger för lite om klockan (ms). */
const MAX_ROUND_TRIP_MS = 2000;

/** Datorns klocka minus serverns, sekunder (positivt = datorn går före), ur provet med kortast svarstid; undefined utan användbart prov. */
export function computerClockOffset(samples: readonly ClockSample[]): number | undefined {
  const usable = samples.filter(sample => sample.receivedAt >= sample.sentAt && sample.receivedAt - sample.sentAt <= MAX_ROUND_TRIP_MS
    && Number.isFinite(sample.serverTimeMs));
  if (usable.length === 0) return undefined;
  const best = usable.reduce((a, b) => b.receivedAt - b.sentAt < a.receivedAt - a.sentAt ? b : a);
  return ((best.sentAt + best.receivedAt) / 2 - best.serverTimeMs) / 1000;
}

/** Mäter med `count` frågor efter varandra. `ask` ger serverns tid i ms (eller kastar). */
export async function measureComputerClock(ask: () => Promise<number>, count = 4, now: () => number = Date.now): Promise<number | undefined> {
  const samples: ClockSample[] = [];
  for (let index = 0; index < count; index += 1) {
    const sentAt = now();
    try { const serverTimeMs = await ask(); samples.push({ sentAt, receivedAt: now(), serverTimeMs }); } catch { /* ett prov som inte gick räknas inte */ }
  }
  return computerClockOffset(samples);
}
