import type { MapProjectSummary, OrganizerMyEventsResponse } from "@o-tid/contracts";
import { todayIn } from "./my-events-order";

/**
 * Steg F4 (docs/form.md, skisserna B01–B08): Mitt O-Tid och Träningar och tävlingar i rader. Ren TypeScript utan klocka: «nu»
 * anges av den som anropar. En rad är ett lopp (ett arrangemang med flera lopp ger en rad per lopp); «i dag» räknas i
 * arrangemangets tidszon.
 */
export type MyEvent = OrganizerMyEventsResponse["events"][number];
export type MyRace = MyEvent["races"][number];
export interface RaceRow { event: MyEvent; race: MyRace; today: string }

function rows(events: readonly MyEvent[], now: Date): RaceRow[] {
  return events.flatMap(event => {
    const today = todayIn(event.timeZone, now);
    return event.races.map(race => ({ event, race, today }));
  });
}

const byDate = (left: RaceRow, right: RaceRow) => left.race.raceDate.localeCompare(right.race.raceDate)
  || (left.race.firstStartTime ?? "").localeCompare(right.race.firstStartTime ?? "") || left.event.eventName.localeCompare(right.event.eventName, "sv");

/** Loppen som går i dag, tidigast först (högst `limit`). */
export function todayRows(events: readonly MyEvent[], now: Date, limit = 3): RaceRow[] {
  return rows(events, now).filter(row => row.race.raceDate === row.today).sort(byDate).slice(0, limit);
}

/** Loppen från i dag och framåt, närmast först; de som redan står i i dag-raden (`shown`) tas inte med igen. */
export function upcomingRows(events: readonly MyEvent[], now: Date, shown: readonly RaceRow[] = [], limit = Infinity): RaceRow[] {
  const skip = new Set(shown.map(row => row.race.raceId));
  return rows(events, now).filter(row => row.race.raceDate >= row.today && !skip.has(row.race.raceId)).sort(byDate).slice(0, limit);
}

/** Loppen som har varit, senaste först. */
export function pastRows(events: readonly MyEvent[], now: Date): RaceRow[] {
  return rows(events, now).filter(row => row.race.raceDate < row.today).sort((left, right) => byDate(right, left));
}

/** Raderna grupperade per månad (ÅÅÅÅ-MM), i den ordning de kommer. */
export function byMonth(list: readonly RaceRow[]): { month: string; rows: RaceRow[] }[] {
  const groups: { month: string; rows: RaceRow[] }[] = [];
  for (const row of list) {
    const month = row.race.raceDate.slice(0, 7);
    const last = groups.at(-1);
    if (last?.month === month) last.rows.push(row);
    else groups.push({ month, rows: [row] });
  }
  return groups;
}

/** Sökningen i listan: arrangemangets och loppets namn, klubben och kartan. */
export function matchesRow(row: RaceRow, query: string): boolean {
  const needle = query.trim().normalize("NFC").toLocaleLowerCase("sv-SE");
  if (!needle) return true;
  return [row.event.eventName, row.race.raceName, row.race.organiser ?? "", row.race.mapName ?? ""]
    .some(value => value.normalize("NFC").toLocaleLowerCase("sv-SE").includes(needle));
}

/** Kontot får öppna arbetsytan (inte den som bara har banläggningen). */
export const canOpenWorkspace = (row: RaceRow) => row.event.role !== "COURSE_SETTER";
/** Banläggningen (eller kartfelen för kartritaren) direkt från raden: ägare, administratörer och den som har behörigheten. */
export const canSetCourses = (row: RaceRow) => row.event.role === "OWNER" || row.event.role === "ADMIN" || row.race.courseSetting !== undefined;
/** Kopiera: ägare och administratörer. */
export const canCopy = (row: RaceRow) => row.event.role === "OWNER" || row.event.role === "ADMIN";

/** Arbetsytan, eller banläggningen för den som bara har den. */
export function raceHref(row: RaceRow): string {
  return canOpenWorkspace(row) ? `/admin/${encodeURIComponent(row.race.raceId)}/manage` : courseSettingHref(row);
}
export function courseSettingHref(row: RaceRow): string {
  return `/admin/${encodeURIComponent(row.race.raceId)}/${row.race.courseSetting === "MAP" ? "course-setting/map-errors" : "course-setting"}`;
}

/** Kartfilens namn utan ändelse («Högdalen.omap» → «Högdalen»). */
export const mapStem = (fileName: string) => fileName.replace(/\.[A-Za-z0-9]{2,5}$/, "").trim() || fileName;

export type ContinueTarget = { kind: "race"; row: RaceRow } | { kind: "map"; project: MapProjectSummary };

const time = (value: string | undefined) => value ? Date.parse(value) || 0 : 0;

/**
 * «Fortsätt där du var»: det lopp kontot senast öppnade (arbetsytan eller banläggningen); annars närmast kommande, annars det
 * senast skapade. Är ett kartprojekt använt senare än det loppet öppnades (eller arrangemanget skapades) visas kartprojektet.
 */
export function continueTarget(events: readonly MyEvent[], projects: readonly MapProjectSummary[], now: Date): ContinueTarget | undefined {
  const all = rows(events, now);
  const opened = all.filter(row => row.race.lastOpenedAt).sort((left, right) => time(right.race.lastOpenedAt) - time(left.race.lastOpenedAt))[0];
  const race = opened ?? upcomingRows(events, now)[0]
    ?? [...all].sort((left, right) => time(right.event.createdAt) - time(left.event.createdAt) || byDate(right, left))[0];
  const project = projects.filter(item => item.status === "OPEN")
    .sort((left, right) => time(right.lastActiveAt) - time(left.lastActiveAt))[0];
  if (project && (!race || time(project.lastActiveAt) > time(race.race.lastOpenedAt ?? race.event.createdAt))) return { kind: "map", project };
  return race ? { kind: "race", row: race } : undefined;
}

/** Kartprojekten senast använda först (öppna före avslutade), högst `limit`. */
export function recentProjects(projects: readonly MapProjectSummary[], limit = 4): MapProjectSummary[] {
  return [...projects].sort((left, right) => (left.status === right.status ? 0 : left.status === "OPEN" ? -1 : 1)
    || time(right.lastActiveAt) - time(left.lastActiveAt)).slice(0, limit);
}
