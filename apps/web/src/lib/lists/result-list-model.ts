import type { PublicClassCourse, PublicRadioResponse, PublicRelayResults, PublicResultListResponse,
  PublicResultStanding } from "@o-tid/contracts";
import { buildCommonSplitTable, buildLegSplitTable, splitTablesByVariant, type SplitTable } from "@o-tid/domain";
import { compareText, matches, searchable } from "./search";
import { clubName, groupByClub, type ClubGroup } from "./start-list-model";
import { listsSv } from "../../i18n/lists-sv";

/**
 * PLAN.md steg 13: en gemensam modell för resultatlistorna i arbetsytan och på den publika sidan. Båda läser de
 * publicerade resultaten; placering, tid efter och sträckplaceringar kommer från resultatmotorn och domänen.
 */

export type ResultStatus = "OK" | "OVERTIME" | "MP" | "DSQ" | "DNF" | "OOC" | "DNS" | "NT";
export type ResultSplit = { controlCode: number; occurrence: number; legMs: number; elapsedMs: number };
/** Rogaining (ADR-0170 beslut 5): kontrollpoäng, straff, summa och de räknade kontrollerna i stämplingsordning. */
export type ResultScore = { controlPoints: number; penalty: number; total: number; controls: { controlCode: number; points: number }[] };
export type ResultRow = {
  /** Länk till löparens resultatsida; saknas i äldre format. */
  publicResultId: string | null;
  name: string; club: string | null; className: string; place: number | null; timeMs: number | null; behindMs: number | null;
  status: ResultStatus; reason: string; variant: string | null; splits: ResultSplit[];
  /** Vid kompakt hämtning (`?splits=0`): anger om löparen har sträcktider trots att `splits` är tom. */
  hasSplits?: boolean | undefined;
  missingControls: number[];
  score: ResultScore | null;
};
/** Mellantider vid klassens radiokontroller (ADR-0172 beslut 5). */
export type RadioClass = PublicRadioResponse["classes"][number];
export type ResultClass = { name: string; rows: ResultRow[];
  /** Radiokontrollerna: de som är ute i skogen och tiderna vid varje kontroll. Saknas utan radio. */
  radio?: RadioClass | undefined;
  /** Rogainingklass: listan visar poäng, straff och summa (sorterad på summa, sedan tid). */
  scored: boolean;
  /** Godkända resultat bygger på olika banversioner: ingen placering visas. */
  mixedCourses: boolean;
  /** Klassens bana med längd och stigning (PLAN.md steg 25); saknas i äldre format. */
  course?: PublicClassCourse | undefined };
export type RelayClass = PublicRelayResults["classes"][number];
export type RelayTeam = RelayClass["teams"][number];
export type ResultListModel = { classes: ResultClass[]; relayClasses: RelayClass[];
  /** Tidszonen för radiopassagernas klockslag; saknas utan radio. */
  radioTimeZone?: string | null | undefined;
  /** Preliminär eller officiell lista (PLAN.md steg 25); saknas i äldre format. */
  standing?: PublicResultStanding | undefined };

type PublicRow = PublicResultListResponse["results"][number];

function row(result: PublicRow): ResultRow {
  return {
    publicResultId: "publicResultId" in result ? result.publicResultId : null,
    name: `${result.givenName} ${result.familyName}`, club: result.organisationName, className: result.className,
    place: "position" in result ? result.position ?? null : null,
    timeMs: "elapsedMs" in result ? result.elapsedMs ?? null : null,
    behindMs: "timeBehindMs" in result ? result.timeBehindMs ?? null : null,
    status: result.status, reason: result.reason,
    variant: "courseVariantCode" in result ? result.courseVariantCode ?? null : null,
    splits: "splits" in result ? (result.splits ?? []).map(split => ({ ...split })) : [],
    ...("hasSplits" in result && result.hasSplits !== undefined ? { hasSplits: result.hasSplits } : {}),
    missingControls: "missingControls" in result ? [...result.missingControls] : [],
    score: "rogaining" in result && result.rogaining ? { controlPoints: result.rogaining.controlPoints, penalty: result.rogaining.penalty,
      total: result.rogaining.total, controls: result.rogaining.controls.map(control => ({ ...control })) } : null
  };
}

/**
 * Serverns ordning (status, poäng, tid, namn) behålls; klasserna kommer i bokstavsordning. Med radio får klasserna
 * sina mellantider, och en klass där ingen läst av än men någon passerat en radiokontroll finns med utan resultat.
 */
export function resultListFromPublic(results: PublicResultListResponse, relay: PublicRelayResults,
  radio?: PublicRadioResponse): ResultListModel {
  const classes = new Map<string, ResultClass>();
  for (const result of results.results) {
    const raceClass = classes.get(result.className) ?? { name: result.className, rows: [], mixedCourses: false, scored: false };
    const value = row(result);
    raceClass.rows.push(value);
    if (value.score) raceClass.scored = true;
    if (result.rankingState === "MIXED_COURSE_VERSIONS") raceClass.mixedCourses = true;
    classes.set(result.className, raceClass);
  }
  const live = radio?.enabled ? radio.classes : [];
  for (const radioClass of live) {
    const raceClass = classes.get(radioClass.className) ?? { name: radioClass.className, rows: [], mixedCourses: false, scored: false };
    classes.set(radioClass.className, { ...raceClass, radio: radioClass });
  }
  const courses = new Map(("classCourses" in results ? results.classCourses ?? [] : []).map(course => [course.className, course]));
  // Samma ordning som servern (svensk bokstavsordning); radioklasserna sorteras in.
  return { classes: [...classes.values()].map(raceClass => courses.has(raceClass.name) ? { ...raceClass, course: courses.get(raceClass.name) } : raceClass)
    .sort((a, b) => a.name.localeCompare(b.name, "sv")), relayClasses: relay.classes,
    radioTimeZone: live.length > 0 ? radio!.timeZone : null, ...("standing" in results && results.standing ? { standing: results.standing } : {}) };
}

/** Alla klassnamn (individuella och stafett) för klassfiltret. */
export function resultClassNames(model: ResultListModel): string[] {
  return [...new Set([...model.classes.map(row => row.name), ...model.relayClasses.map(row => row.name)])].sort(compareText);
}

const teamMatches = (needle: string, team: RelayTeam) =>
  matches(needle, team.name, team.organisationName, ...team.legs.flatMap(leg => [`${leg.givenName} ${leg.familyName}`, leg.organisationName]));

/** ADR-0191 beslut 2: klubbarna i resultatlistan (löpare och stafettlag), i bokstavsordning, för klubbfiltret. */
export function resultClubs(model: ResultListModel): string[] {
  const clubs = new Set([...model.classes.flatMap(raceClass => raceClass.rows.map(row => clubName(row.club))),
    ...model.relayClasses.flatMap(raceClass => raceClass.teams.map(team => clubName(team.organisationName)))]
    .filter((club): club is string => club !== null));
  return [...clubs].sort(compareText);
}

/**
 * Sök (namn, klubb, lag), klassfilter och klubbfilter (ADR-0191 beslut 2: klubbens löpare och lag i alla klasser, med sina
 * placeringar i klassen). Klasser utan träffar döljs.
 */
export function filterResults(model: ResultListModel, query: string, className: string, club = ""): ResultListModel {
  const needle = searchable(query.trim());
  const inClub = (value: string | null | undefined) => !club || clubName(value) === club;
  return {
    classes: model.classes.filter(row => !className || row.name === className).flatMap(raceClass => {
      if (!needle && !club) return [raceClass];
      const rows = raceClass.rows.filter(result => inClub(result.club) && (!needle || matches(needle, result.name, result.club)));
      // Radiopassagerna följer klubbfiltret som löparna; med bara söktext som förut.
      const radio = raceClass.radio ? filterRadio(raceClass.radio, needle, club) : undefined;
      return rows.length || radio ? [{ ...raceClass, rows, radio }] : [];
    }),
    relayClasses: model.relayClasses.filter(row => !className || row.name === className).flatMap(raceClass => {
      if (!needle && !club) return [raceClass];
      const teams = raceClass.teams.filter(team => inClub(team.organisationName) && (!needle || teamMatches(needle, team)));
      const numbers = new Set(teams.map(team => team.number));
      return teams.length ? [{ ...raceClass, teams, legs: raceClass.legs.map(leg => ({ ...leg,
        results: leg.results.filter(result => numbers.has(result.teamNumber)) })) }] : [];
    }),
    radioTimeZone: model.radioTimeZone,
    standing: model.standing
  };
}

/** Sökningen i radiodelen: löpare (namn, klubb) som är ute och vid kontrollerna. Undefined utan träffar. */
function filterRadio(radio: RadioClass, needle: string, club: string): RadioClass | undefined {
  const hit = (passage: RadioClass["onTheWay"][number]) => (!club || clubName(passage.organisationName) === club) &&
    (!needle || matches(needle, `${passage.givenName} ${passage.familyName}`, passage.organisationName));
  const onTheWay = radio.onTheWay.filter(hit);
  const controls = radio.controls.map(control => ({ ...control, passages: control.passages.filter(hit) }));
  return onTheWay.length || controls.some(control => control.passages.length) ? { ...radio, onTheWay, controls } : undefined;
}

export type SplitGroup = { className: string; variant: string | null; rows: ResultRow[]; table: SplitTable };

/**
 * Sträcktider per klass (domänens sträcktidsanalys). En gafflad klass delas per variant, eftersom sträckorna bara
 * kan jämföras inom samma variant. Löpare utan sträcktider visas inte; brutit, disk, utom tävlan och deltog utan tid med
 * avläsning (steg 38) visas med sträcktiderna fram till sista stämplade kontrollen, utan placering.
 */
export function splitGroups(raceClass: ResultClass): SplitGroup[] {
  const rows = raceClass.rows.filter(result => result.splits.length > 0 || result.timeMs !== null);
  return splitTablesByVariant(rows.map((result, index) => ({ key: String(index), ok: result.status === "OK", variant: result.variant,
    ...(result.timeMs === null ? {} : { elapsedMs: result.timeMs }), splits: result.splits })))
    .map(group => ({ className: raceClass.name, variant: group.variant, rows: group.keys.map(key => rows[Number(key)]!), table: group.table }));
}

/**
 * Steg 49: en gafflad klass som en tabell per sträcka (kontrollpar): alla som sprungit sträckan jämförs, oavsett variant.
 * Undefined när klassen inte är gafflad.
 */
export function legSplitGroup(raceClass: ResultClass): SplitGroup | undefined {
  const rows = raceClass.rows.filter(result => result.splits.length > 0 || result.timeMs !== null);
  if (!rows.some(row => row.variant !== null)) return undefined;
  const table = buildLegSplitTable(rows.map((result, index) => ({ key: String(index), ok: result.status === "OK", variant: result.variant,
    ...(result.timeMs === null ? {} : { elapsedMs: result.timeMs }), splits: result.splits })));
  return { className: raceClass.name, variant: null, rows, table };
}

/**
 * Ägaren 2026-12-01: en gafflad klass samlad i en tabell. Kontrollerna som alla passerar är kolumner; en gafflad sträcka
 * är tiden mellan två sådana, oavsett gren (`column.forked`). Undefined när klassen inte är gafflad.
 */
export function commonSplitGroup(raceClass: ResultClass): SplitGroup | undefined {
  const rows = raceClass.rows.filter(result => result.splits.length > 0 || result.timeMs !== null);
  if (!rows.some(row => row.variant !== null)) return undefined;
  const table = buildCommonSplitTable(rows.map((result, index) => ({ key: String(index), ok: result.status === "OK", variant: result.variant,
    ...(result.timeMs === null ? {} : { elapsedMs: result.timeMs }), splits: result.splits })));
  return { className: raceClass.name, variant: null, rows, table };
}

export type ClubResultRow = { className: string; result: ResultRow };
export type ClubTeamRow = { className: string; team: RelayTeam };
export type ClubResults = {
  club: string | null; runners: ClubResultRow[]; teams: ClubTeamRow[];
  /** Antal löpare, godkända och pallplatser (plats 1–3) för individuella resultat. */
  summary: { runners: number; approved: number; podium: number };
};

/** Resultaten per klubb: individuella löpare i klassordning och stafettlag. */
export function resultsByClub(model: ResultListModel): ClubResults[] {
  type Item = { kind: "RUNNER"; row: ClubResultRow } | { kind: "TEAM"; row: ClubTeamRow };
  const items: Item[] = [
    ...model.classes.flatMap(raceClass => raceClass.rows.map(result => ({ kind: "RUNNER" as const, row: { className: raceClass.name, result } }))),
    ...model.relayClasses.flatMap(raceClass => raceClass.teams.map(team => ({ kind: "TEAM" as const, row: { className: raceClass.name, team } })))
  ];
  return groupByClub(items, item => item.kind === "RUNNER" ? item.row.result.club : item.row.team.organisationName)
    .map(({ club, rows }: ClubGroup<Item>) => {
      const runners = rows.flatMap(item => item.kind === "RUNNER" ? [item.row] : []);
      return { club, runners, teams: rows.flatMap(item => item.kind === "TEAM" ? [item.row] : []),
        summary: { runners: runners.length, approved: runners.filter(row => row.result.status === "OK").length,
          podium: runners.filter(row => row.result.place !== null && row.result.place <= 3).length } };
    });
}

/** En rad i klubbsammanställningen (ADR-0191 beslut 2). Ett stafettlag räknas som en start. */
export type ClubSummaryRow = { club: string | null; starters: number; finished: number; first: number; second: number; third: number };

/**
 * ADR-0191 beslut 2: sammanställning per klubb som i MeOS: startande (alla med resultat utom ej start), fullföljda
 * (godkända) och placeringarna 1–3. Klubbarna i bokstavsordning, utan klubb sist; totalraden räknas av den som visar.
 */
export function clubSummary(model: ResultListModel): ClubSummaryRow[] {
  type Item = { status: string; place: number | null; club: string | null };
  const items: Item[] = [
    ...model.classes.flatMap(raceClass => raceClass.rows.map(row => ({ status: row.status, place: row.place, club: row.club }))),
    ...model.relayClasses.flatMap(raceClass => raceClass.teams.map(team => ({ status: team.status, place: team.position ?? null,
      club: team.organisationName })))
  ];
  return groupByClub(items, item => item.club).map(({ club, rows }) => ({ club,
    starters: rows.filter(row => row.status !== "DNS").length, finished: rows.filter(row => row.status === "OK").length,
    first: rows.filter(row => row.place === 1).length, second: rows.filter(row => row.place === 2).length,
    third: rows.filter(row => row.place === 3).length }));
}

/** Totalraden i klubbsammanställningen. */
export function clubSummaryTotal(rows: readonly ClubSummaryRow[]): Omit<ClubSummaryRow, "club"> {
  return rows.reduce((sum, row) => ({ starters: sum.starters + row.starters, finished: sum.finished + row.finished,
    first: sum.first + row.first, second: sum.second + row.second, third: sum.third + row.third }),
  { starters: 0, finished: 0, first: 0, second: 0, third: 0 });
}

/** Banans texter (svenska eller engelska, `lists-en.ts`). */
type CourseTexts = { readonly name: (name: string) => string; readonly km: (km: string) => string; readonly climb: (meters: number) => string };

/** "Bana Lång · 4,2 km · 120 m" för listornas klassrubriker (PLAN.md steg 25). Längd och stigning visas när de finns. */
export function courseLine(course: { courseName: string; lengthMeters: number | null; climbMeters: number | null },
  text: CourseTexts = listsSv.course, locale = "sv-SE"): string {
  return [text.name(course.courseName), courseMeasures(course.lengthMeters, course.climbMeters, text, locale)].filter(Boolean).join(" · ");
}

/** "4,2 km · 120 m", eller tom text när varken längd eller stigning är känd. */
export function courseMeasures(lengthMeters: number | null, climbMeters: number | null, text: CourseTexts = listsSv.course, locale = "sv-SE"): string {
  const km = lengthMeters === null ? null
    : text.km((lengthMeters / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  return [km, climbMeters === null ? null : text.climb(climbMeters)].filter(Boolean).join(" · ");
}
