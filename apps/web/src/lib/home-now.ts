import type { PublicRaceListing, PublicRaceListItem } from "@o-tid/application";

/**
 * Steg F9: förstasidans andra block (skisserna E01/E02). Samma data och regler som tävlingslistan (`listPublicRaces`: bara publika
 * lopp, «i dag» i tävlingens tidszon). Gult betyder i dag:
 * - `now`: lopp i dag som har börjat (första start passerad eller ingen angiven) – «Pågår nu», och nästa som börjar senare i dag.
 * - `today`: lopp i dag som inte har börjat än – «I dag» med första start.
 * - `next`: inget i dag – blocket är ljust: «Nästa» (de närmaste kommande) och «Senaste resultat» (det senast genomförda).
 * - `none`: inga publika lopp alls – blocket visas inte.
 */
export const NOW_SHOWN = 3;
const NEXT_SHOWN = 2;

export type HomeNow =
  | { kind: "now"; races: PublicRaceListItem[]; more: number; later: PublicRaceListItem | undefined; evening: boolean }
  | { kind: "today"; races: PublicRaceListItem[]; more: number }
  | { kind: "next"; upcoming: PublicRaceListItem[]; latest: PublicRaceListItem | undefined }
  | { kind: "none" };

/** Klockslaget «HH:MM» i Stockholm (första start räknas i svensk tid, som i tävlingslistan). */
export function stockholmClock(now: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
}

/** Kvällen börjar 17.00: «I kväll» i stället för «Senare i dag». */
const EVENING = "17:00";

export function homeNow(listing: Pick<PublicRaceListing, "ongoing" | "upcoming" | "recent">, clock: string): HomeNow {
  const started = listing.ongoing.filter(race => !race.firstStartTime || race.firstStartTime <= clock);
  const later = listing.ongoing.filter(race => race.firstStartTime && race.firstStartTime > clock)
    .sort((a, b) => (a.firstStartTime ?? "").localeCompare(b.firstStartTime ?? ""));
  if (started.length > 0) {
    const next = later[0];
    return { kind: "now", races: started.slice(0, NOW_SHOWN), more: started.length - Math.min(started.length, NOW_SHOWN) + Math.max(later.length - 1, 0),
      later: next, evening: Boolean(next?.firstStartTime && next.firstStartTime >= EVENING) };
  }
  if (later.length > 0) return { kind: "today", races: later.slice(0, NOW_SHOWN), more: Math.max(later.length - NOW_SHOWN, 0) };
  if (listing.upcoming.length > 0 || listing.recent.length > 0) {
    return { kind: "next", upcoming: listing.upcoming.slice(0, NEXT_SHOWN), latest: listing.recent[0] };
  }
  return { kind: "none" };
}
