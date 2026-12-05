import { parseRaceClock, raceDayWindow } from "./race-clock";

/**
 * Avanmälda löpare (ADR-0170 tillägg 2026-12-05). Ägaren: den som avanmäler sig före det ordinarie anmälningsstoppet stryks
 * helt; den som avanmäler sig efter stoppet ska ändå betala och blir återbud. Båda döljs i alla listor. Avgörs av när O-Tid
 * ser avanmälan (Eventor-uppdateringen eller ej start-beslutet). Från tävlingsdagen gäller ej start som förut.
 */

/** Utfallet av en avanmälan: STRIKE = stryk, LATE = återbud, DNS = ej start (tävlingsdagen och efter). */
export type WithdrawalOutcome = "STRIKE" | "LATE" | "DNS";

/** Förvalet när «Ordinarie anmälningsstopp» inte är ifyllt: så många dagar före tävlingsdagen, kl 23.59 i tävlingens tidszon. */
export const DEFAULT_ENTRY_DEADLINE_DAYS_BEFORE = 7;
const DEFAULT_ENTRY_DEADLINE_CLOCK = "23:59";

function daysBefore(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day - days)).toISOString().slice(0, 10);
}

/**
 * Det ordinarie anmälningsstoppet som gäller: det ifyllda, annars en vecka före tävlingsdagen kl 23.59 i tävlingens tidszon
 * (väggklockan, så att en sommartidsövergång under veckan inte flyttar stoppet). `explicit` saknas eller null = förvalet.
 * Ger null bara när datumet eller tidszonen är ogiltig.
 */
export function effectiveEntryDeadline(input: { raceDate: string; timeZone: string; explicit?: string | Date | null })
  : { readonly at: string; readonly source: "SETTING" | "DEFAULT" } | null {
  if (input.explicit) {
    const ms = new Date(input.explicit).getTime();
    if (Number.isFinite(ms)) return { at: new Date(ms).toISOString(), source: "SETTING" };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.raceDate)) return null;
  let at: string | null;
  try { at = parseRaceClock(daysBefore(input.raceDate, DEFAULT_ENTRY_DEADLINE_DAYS_BEFORE), DEFAULT_ENTRY_DEADLINE_CLOCK, input.timeZone); }
  catch { return null; }
  return at ? { at, source: "DEFAULT" } : null;
}

/**
 * Vad en avanmälan som O-Tid ser vid `seenAt` blir som förval. Stoppet gäller hela sin minut (23.59 = till 23.59.59). Från
 * tävlingsdagens början (00.00 i tävlingens tidszon) blir det ej start; utan giltigt datum också ej start (som förut).
 */
export function withdrawalOutcome(input: { seenAt: Date; raceDate: string; timeZone: string; deadline: string | null }): WithdrawalOutcome {
  const seen = input.seenAt.getTime();
  let window: ReturnType<typeof raceDayWindow>;
  try { window = raceDayWindow(input.raceDate, input.timeZone); } catch { window = null; }
  if (!window || !Number.isFinite(seen) || seen >= window.startMs) return "DNS";
  const deadline = input.deadline ? Date.parse(input.deadline) : Number.NaN;
  if (!Number.isFinite(deadline)) return "LATE";
  return seen < deadline + 60_000 ? "STRIKE" : "LATE";
}
