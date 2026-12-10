/**
 * Tävlingsdag relativt den verkliga klockan för tester som kör tjänsterna med en fast klocka men skapar konton och
 * sessioner med verklig tid. Ett fast datum (t.ex. 2026-12-09) passerar: då ligger sessionens utfärdande efter testets
 * klocka och testerna faller (CI rött kvällen 2026-12-09, se commit 8908f1d). Tävlingsdagen här är en vecka fram i
 * Stockholm, så sessioner utfärdade nu gäller (30 dagar) både med verklig och fast klocka.
 */
const DAY_MS = 86_400_000;

/** Kalenderdatum (YYYY-MM-DD) i Stockholm för ett ögonblick. */
export function stockholmDate(at: Date | number): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(at));
}

/** Datumet `days` dagar efter `date` (YYYY-MM-DD). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Tävlingsdagen: en vecka efter i dag i Stockholm. */
export const RELATIVE_RACE_DATE = stockholmDate(Date.now() + 7 * DAY_MS);

/** Ögonblicket `utcClock` (HH:MM:SS, UTC) på `date`; 10–22 UTC ligger på samma dag i Stockholm året runt. */
export const utcOn = (date: string, utcClock: string) => new Date(`${date}T${utcClock}.000Z`);
