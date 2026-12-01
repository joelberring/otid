import { sql } from "drizzle-orm";
import type { GeoRaceBlockView } from "@o-tid/contracts";
import { GEO_RACE_BLOCK_DEFAULTS, geoRaceBlockAt, type GeoRaceBlockRace, type GeoRaceBlockSettings } from "@o-tid/domain";
import type { DbExecutor } from "./snapshot";

/**
 * Tävlingsspärren för laserkörningarna (ADR-0219 tillägg 2026-12-01): under en tävling lämnas inga geo-jobb ut och ingen ny
 * geo-server startas; nya jobb läggs i kön som vanligt och körs när fönstret är slut. Fönstret räknas i `@o-tid/domain`
 * (`geoRaceBlockAt`). Inställningarna i miljön (docs/drift.md): `OTID_GEO_RACE_BLOCK=off` stänger av spärren,
 * `OTID_GEO_RACE_BLOCK_BEFORE_MIN` (60), `OTID_GEO_RACE_BLOCK_AFTER_MIN` (150) och `OTID_GEO_RACE_BLOCK_MIN_ENTRIES` (20).
 */
type Environment = Record<string, string | undefined>;

export function geoRaceBlockSettings(environment: Environment = process.env): GeoRaceBlockSettings | undefined {
  if (environment.OTID_GEO_RACE_BLOCK?.trim().toLowerCase() === "off") return undefined;
  // En tom variabel (som compose skickar när den inte är satt) ger förvalet.
  const number = (value: string | undefined, fallback: number, max: number) => {
    const parsed = Number(value?.trim());
    return value?.trim() && Number.isInteger(parsed) && parsed >= 0 && parsed <= max ? parsed : fallback;
  };
  return {
    beforeMinutes: number(environment.OTID_GEO_RACE_BLOCK_BEFORE_MIN, GEO_RACE_BLOCK_DEFAULTS.beforeMinutes, 24 * 60),
    afterMinutes: number(environment.OTID_GEO_RACE_BLOCK_AFTER_MIN, GEO_RACE_BLOCK_DEFAULTS.afterMinutes, 24 * 60),
    minEntries: number(environment.OTID_GEO_RACE_BLOCK_MIN_ENTRIES, GEO_RACE_BLOCK_DEFAULTS.minEntries, 100_000)
  };
}

type RaceRow = { race_date: string; time_zone: string; first_start_time: string | null; entries: number; demo: boolean;
  first_entry: Date | string | null; last_entry: Date | string | null; first_leg: Date | string | null; last_leg: Date | string | null };

/**
 * Tävlingarna som kan ha ett fönster nu: tävlingsdatum två dygn bakåt till ett framåt (tävlingar över midnatt och alla
 * tidszoner ryms; fönstret själv räknas ur starttiderna). Gästdemons övningstävlingar markeras som demo (som `raceDayNow`).
 */
async function candidateRaces(db: DbExecutor, now: Date): Promise<GeoRaceBlockRace[]> {
  const rows = (await db.execute<RaceRow>(sql`
    select r.race_date::text as race_date, e.time_zone, r.first_start_time,
      (select count(*)::int from entry n where n.race_id = r.id and n.struck_at is null) as entries,
      exists (select 1 from event_administration_grant g join user_account u on u.id = g.account_id
        where g.event_id = e.id and u.guest_expires_at is not null) as demo,
      s.first_entry, s.last_entry, l.first_leg, l.last_leg
    from race r join event e on e.id = r.event_id
    cross join lateral (select min(fixed_start_time) as first_entry, max(fixed_start_time) as last_entry from entry
      where race_id = r.id and struck_at is null and fixed_start_time is not null) s
    cross join lateral (select min(start_time) as first_leg, max(start_time) as last_leg from relay_leg
      where race_id = r.id and start_time is not null) l
    where r.race_date between (${now.toISOString()}::timestamptz - interval '2 days')::date and (${now.toISOString()}::timestamptz + interval '1 day')::date`)).rows;
  return rows.map(row => ({ raceDate: row.race_date, timeZone: row.time_zone, firstStartTime: row.first_start_time, entries: Number(row.entries),
    demo: row.demo === true,
    starts: [row.first_entry, row.last_entry, row.first_leg, row.last_leg].filter((value): value is Date | string => value !== null)
      .map(value => value instanceof Date ? value : new Date(value)) }));
}

/** Klockslaget HH:MM i tävlingens tidszon (meddelandet säger «ca HH:MM»). */
function clockIn(instant: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("sv-SE", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant);
  } catch {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant);
  }
}

/** Spärren just nu (när den slutar), eller inget när ingen tävling spärrar eller spärren är avstängd. */
export async function geoRaceBlock(db: DbExecutor, now: Date, environment: Environment = process.env): Promise<GeoRaceBlockView | undefined> {
  return geoRaceBlockWith(db, now, geoRaceBlockSettings(environment));
}

/** Samma med färdiga inställningar (geo-serverns varv); inget när spärren är avstängd. */
export async function geoRaceBlockWith(db: DbExecutor, now: Date, settings: GeoRaceBlockSettings | undefined): Promise<GeoRaceBlockView | undefined> {
  if (!settings) return undefined;
  const window = geoRaceBlockAt(await candidateRaces(db, now), now, settings);
  if (!window) return undefined;
  const until = new Date(window.untilMs);
  return { until: until.toISOString(), clock: clockIn(until, window.timeZone) };
}

/** Meddelandet till användaren (laserpanelen och guiden har samma text i i18n, med engelska). */
export const geoRaceBlockMessage = (block: GeoRaceBlockView): string =>
  `En tävling pågår i O-Tid. Laserkörningen startar automatiskt ca ${block.clock}.`;
