import { parseRaceClock } from "./race-clock";

/**
 * Tävlingsspärren för laserkörningarna (ADR-0219 tillägg 2026-12-01, ägaren inför nattävlingen 9 december): från en stund
 * före tävlingens första start till en stund efter den sista planerade starten lämnas inga geo-jobb ut och ingen ny
 * geo-server startas, så att all trafik genom `web` går till tävlingen. Bara tävlingar med minst `minEntries` deltagare
 * (inte strukna) och som inte är gästdemons övningstävlingar räknas, så att en liten träning inte stoppar allas kartjobb.
 * Ren funktion: allt räknas i ögonblick (UTC), och tävlingens klockslag tolkas i tävlingens tidszon.
 */
export interface GeoRaceBlockSettings {
  /** Minuter före första start då spärren börjar (förval 60). */
  readonly beforeMinutes: number;
  /** Minuter efter sista planerade start då spärren slutar (förval 150; masstart: första start + 2,5 h). */
  readonly afterMinutes: number;
  /** Tävlingar med färre deltagare (inte strukna) räknas inte (förval 20). */
  readonly minEntries: number;
}

export const GEO_RACE_BLOCK_DEFAULTS: GeoRaceBlockSettings = { beforeMinutes: 60, afterMinutes: 150, minEntries: 20 };

export interface GeoRaceBlockRace {
  /** Tävlingsdatumet "ÅÅÅÅ-MM-DD" och tidszonen; bara för "Första start" (HH:MM) i inställningarna. */
  readonly raceDate: string;
  readonly timeZone: string;
  readonly firstStartTime: string | null;
  /** Planerade starter som ögonblick: deltagarnas fasta starttider, stafettens masstarter och omstarter. */
  readonly starts: readonly (string | Date)[];
  /** Deltagare som inte är strukna. */
  readonly entries: number;
  /** Gästdemons övningstävling (eller annan tävling som aldrig ska spärra). */
  readonly demo: boolean;
}

export interface GeoRaceWindow { readonly fromMs: number; readonly untilMs: number; readonly timeZone: string }

const MINUTE = 60_000;

/** Tävlingens spärrfönster, eller inget (för liten, demo eller utan någon känd starttid). */
export function geoRaceWindow(race: GeoRaceBlockRace, settings: GeoRaceBlockSettings = GEO_RACE_BLOCK_DEFAULTS): GeoRaceWindow | undefined {
  if (race.demo || race.entries < settings.minEntries) return undefined;
  const instants = race.starts.map(start => start instanceof Date ? start.getTime() : Date.parse(start)).filter(Number.isFinite);
  const first = race.firstStartTime ? parseRaceClock(race.raceDate, race.firstStartTime, race.timeZone) : null;
  if (first) instants.push(Date.parse(first));
  if (instants.length === 0) return undefined;
  return { fromMs: Math.min(...instants) - settings.beforeMinutes * MINUTE, untilMs: Math.max(...instants) + settings.afterMinutes * MINUTE,
    timeZone: race.timeZone };
}

/**
 * Spärren just nu: när slutar den (och i vilken tidszon klockslaget ska visas), eller inget. Överlappar flera tävlingars
 * fönster gäller det som slutar sist; ett fönster som börjar innan det gällande har slutat förlänger det.
 */
export function geoRaceBlockAt(races: readonly GeoRaceBlockRace[], now: Date, settings: GeoRaceBlockSettings = GEO_RACE_BLOCK_DEFAULTS)
  : GeoRaceWindow | undefined {
  const at = now.getTime();
  const windows = races.map(race => geoRaceWindow(race, settings)).filter((window): window is GeoRaceWindow => window !== undefined)
    .sort((a, b) => a.fromMs - b.fromMs);
  let current: GeoRaceWindow | undefined;
  for (const window of windows) {
    if (current ? window.fromMs <= current.untilMs : window.fromMs <= at && at < window.untilMs) {
      if (!current || window.untilMs > current.untilMs) current = { fromMs: current?.fromMs ?? window.fromMs, untilMs: window.untilMs, timeZone: window.timeZone };
    }
  }
  return current && current.fromMs <= at && at < current.untilMs ? current : undefined;
}
