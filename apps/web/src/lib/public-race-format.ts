import type { RaceType } from "@o-tid/contracts";
import { zonedDate } from "@o-tid/domain";
import { humanDate, type DateLanguage } from "./human-date";

/**
 * Datum och adresser på den publika ytan (ADR-0172 beslut 4). Ren formatering utan I/O, så att startsidan,
 * tävlingssidan, QR-sidan och arbetsytan skriver samma sak.
 */

/**
 * Tävlingens datum (ÅÅÅÅ-MM-DD) som man säger det (steg F6, `lib/human-date.ts`): «tors 8 okt 2026», «Thu 8 Oct 2026»; året
 * utelämnas när det är samma år som `today`, och står alltid med när `today` saknas.
 */
export function formatRaceDate(raceDate: string, language: DateLanguage, today = ""): string {
  return humanDate(raceDate, language, today);
}

/** Ett ögonblick som «5 okt 18.02» («5 Oct 18:02») i tävlingens tidszon; klockslag med punkt på svenska (docs/form.md «Text»). */
export function formatRaceInstant(instant: string, timeZone: string, language: DateLanguage = "sv"): string {
  const at = new Date(instant);
  if (!Number.isFinite(at.getTime())) return "–";
  const clock = new Intl.DateTimeFormat("sv-SE", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  return `${humanDate(zonedDate(at, timeZone), language, zonedDate(at, timeZone), { weekday: false })} ${language === "sv" ? clock.replace(":", ".") : clock}`;
}

/** Dagens datum (ÅÅÅÅ-MM-DD) i en tidszon. */
export function todayIn(timeZone: string, now = new Date()): string {
  return zonedDate(now, timeZone);
}

/** Tävlingssidans korta adress. */
export const raceHubPath = (shortCode: string) => `/t/${shortCode}`;
export const raceQrPath = (shortCode: string) => `/t/${shortCode}/qr`;

/** Adressen som text utan protokoll, t.ex. "o-tid.se/t/k7m2qx", för utskrift och visning. */
export function displayAddress(origin: string, path: string): string {
  const url = new URL(path, origin);
  return `${url.host}${url.pathname}`;
}

/** Sträcktidsanalysen finns för individuella klasser (PLAN.md steg 16): inte stafett eller rogaining. */
export const hasSplitAnalysis = (raceType: RaceType) => raceType !== "RELAY" && raceType !== "ROGAINING";
