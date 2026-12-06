import type { ReadoutPackage, SportidentReadoutPayload } from "@o-tid/contracts";
import { cardPunchList, courseVariantForReadout, excludedVariantsFitting, wrongMapVariants, evaluateCardReadout, evaluateReadoutForEntry, okWithoutSplits, prepareReadoutForEvaluation, startPunchNote, withCourseFromPunches, teamSprintChangeoverProblem, type CardPunchList, type EvaluationResult,
  type RaceSnapshot, type RogainingScore, type StartPunchNote, type TeamSprintEachLegPart } from "@o-tid/domain";
import { localRelay, relaySnapshot, routeTeamSprintLocally, type LocalRelay } from "./relay";
import type { QueuedRegistration } from "./store";

/** Det som avläsningsvyn visar direkt efter en avläsning, före serverns svar. */
export interface LocalVerdict {
  readonly status: EvaluationResult["status"];
  readonly reason: EvaluationResult["reason"];
  /** Deltagaren som brickan hör till (för kvittots länk till löparens resultat). */
  readonly entryId?: string;
  readonly name?: string;
  readonly club?: string;
  readonly className?: string;
  /** Gafflad bana: varianten som avläsningen bedömdes mot; `assigned` är falskt när den valts efter stämplingarna. */
  readonly variant?: { readonly code: string; readonly assigned: boolean };
  /**
   * Användartestet 2026-11-12 (fel C): brickan kopplades här till en anmäld löpare vars tilldelade variant inte är den som
   * stämplingarna passar. Avläsningen bedöms mot `fittingCode`, som på servern.
   */
  readonly variantChange?: { readonly assignedCode: string; readonly fittingCode: string };
  /** Steg 61: felstämplad mot den tilldelade varianten, men stämplingarna passar en annan variant av samma bana ("fel karta?"). */
  readonly wrongMap?: { readonly assignedCode: string; readonly fittingCodes: readonly string[] };
  /** ADR-0198: stämplingarna passar en variant som banläggningen valt bort (bara ett besked). */
  readonly excludedVariant?: readonly string[];
  readonly elapsedMs?: number;
  readonly missingControls: readonly number[];
  /** Sträcktider: kontrollkod, tid från start och tid för sträckan. */
  readonly splits: readonly { readonly controlCode: number; readonly elapsedMs: number; readonly legMs: number }[];
  /** Stafett: laget, sträckan och lagets resultat efter sträckan. */
  readonly relay?: LocalRelay;
  /** Rogaining (ADR-0170 beslut 5): poäng, straff, summa och de räknade kontrollerna. */
  readonly rogaining?: RogainingScore;
  /** Minutstart (PLAN.md steg 25): sen eller tidig startstämpling, eller starttid från stämplingen. */
  readonly startNote?: StartPunchNote;
  /** Hyrbricka som ska samlas in (PLAN.md steg 25). */
  readonly rental?: boolean;
  /** Felstämplad eller okänd bricka (PLAN.md steg 27): alla stämplingar på brickan mot banan och tävlingsdagen. */
  readonly punchList?: CardPunchList;
  /** Steg 45: godkänt men utan en enda sträcktid (stämplingarna ligger före start eller efter mål). */
  readonly splitsMissing?: true;
  /** Oröjd bricka (PLAN.md steg 31): gamla stämplingar som inte räknades, även när resultatet är godkänt. */
  readonly ignoredPunches?: number;
  /**
   * Steg 31 (B4): brickan har redan lästs ut för deltagaren. `certain`: en tidigare avläsning i den här webbläsaren har
   * andra stämplingar; annars har deltagaren ett resultat enligt paketet (kan vara samma bricka läst på en annan dator,
   * serverns svar avgör).
   */
  readonly alreadyReadOutBy?: { readonly entryId: string; readonly classId: string; readonly name: string; readonly className: string;
    readonly certain: boolean };
  /**
   * Steg 50: teamsprint med utläsning efter varje sträcka – utläsningen gick inte att lägga på någon av löparens sträckor:
   * måltiden är före sträcka `leg`:s mål, eller löparen är redan utläst efter alla sina sträckor.
   */
  readonly teamSprintProblem?: { readonly kind: "EARLIER_FINISH"; readonly leg: number } | { readonly kind: "ALL_READ" };
}

/** Har brickan använts i ett nytt lopp (start- eller kontrollstämpling) efter den förra avläsningens mål? */
export function laterRunThan(previous: Pick<SportidentReadoutPayload, "startPunchedAt" | "finishPunchedAt" | "punches">,
  next: Pick<SportidentReadoutPayload, "startPunchedAt" | "punches">): boolean {
  const times = [previous.finishPunchedAt, previous.startPunchedAt, ...previous.punches.map((punch) => punch.punchedAt)]
    .flatMap((value) => value === undefined ? [] : [Date.parse(value)]).filter(Number.isFinite);
  const end = previous.finishPunchedAt !== undefined ? Date.parse(previous.finishPunchedAt) : Math.max(...times);
  if (!Number.isFinite(end)) return false;
  return (next.startPunchedAt !== undefined && Date.parse(next.startPunchedAt) > end) ||
    next.punches.some((punch) => Date.parse(punch.punchedAt) > end);
}

/** Samma bricka, start, mål och stämplingar. */
export function samePayloadContent(left: Pick<SportidentReadoutPayload, "cardNumber" | "startPunchedAt" | "finishPunchedAt" | "punches">,
  right: Pick<SportidentReadoutPayload, "cardNumber" | "startPunchedAt" | "finishPunchedAt" | "punches">): boolean {
  const ms = (value: string | undefined) => value === undefined ? null : Date.parse(value);
  return left.cardNumber === right.cardNumber && ms(left.startPunchedAt) === ms(right.startPunchedAt) &&
    ms(left.finishPunchedAt) === ms(right.finishPunchedAt) && left.punches.length === right.punches.length &&
    left.punches.every((punch, index) => punch.code === right.punches[index]!.code &&
      Date.parse(punch.punchedAt) === Date.parse(right.punches[index]!.punchedAt));
}

/**
 * Paketet med de direktanmälningar och kopplingar som gjorts i den här webbläsaren men som paketet inte känner än (PLAN.md
 * steg 25 och 29), så att avläsningen bedöms lokalt mot den nya eller valda deltagaren även utan nät. En avvisad anmälan
 * räknas inte, och när paketet redan har brickan gäller paketet (servern kan ha kopplat brickan till någon som anmälts
 * någon annanstans). En koppling släpper deltagarens tidigare bricka, som på servern.
 */
export function withLocalRegistrations(pkg: ReadoutPackage, registrations: readonly QueuedRegistration[]): ReadoutPackage {
  const withCourses = withLocalCourses(pkg, registrations);
  return withLocalEntries(withCourses, registrations);
}

/**
 * «Ny bana från stämplingarna» (ägaren 2026-12-06): banor och klasser som skapats här men som paketet inte har än, med samma
 * id:n som servern får. Nästa bricka med samma stämplingar hittar då banan i den vanliga bästa-passningen även utan nät. En
 * avvisad begäran räknas inte; när paketet har klassen (servern har tagit emot) gäller paketet.
 */
function withLocalCourses(pkg: ReadoutPackage, registrations: readonly QueuedRegistration[]): ReadoutPackage {
  let snapshot = pkg.raceSnapshot as RaceSnapshot;
  for (const row of registrations) {
    const request = row.request;
    if (row.status === "rejected" || "target" in request || !request.newCourse) continue;
    snapshot = withCourseFromPunches(snapshot, { ...request.newCourse, classId: request.classId, createdAt: row.createdAt });
  }
  return snapshot === pkg.raceSnapshot ? pkg : { ...pkg, raceSnapshot: snapshot as ReadoutPackage["raceSnapshot"] };
}

function withLocalEntries(pkg: ReadoutPackage, registrations: readonly QueuedRegistration[]): ReadoutPackage {
  const snapshot = pkg.raceSnapshot;
  const known = new Set(snapshot.cardAssignments.filter((assignment) => assignment.active).map((assignment) => assignment.cardNumber));
  const classes = new Set(snapshot.classes.map((raceClass) => raceClass.id));
  const entries = new Map(snapshot.entries.map((entry) => [entry.id, entry]));
  const added = new Map<string, QueuedRegistration>();
  for (const row of registrations) {
    // Steg 31 (B4): en lånad bricka flyttas till den nya eller valda deltagaren även om paketet redan känner brickan.
    if (row.status === "rejected" || (known.has(row.request.cardNumber) && !row.request.borrowedCard) ||
      added.has(row.request.cardNumber)) continue;
    const request = row.request;
    if ("target" in request ? entries.get(request.entryId)?.classId === request.expectedClassId : classes.has(request.classId)) {
      added.set(request.cardNumber, row);
    }
  }
  if (added.size === 0) return pkg;
  const rows = [...added.values()];
  const linkedEntries = new Set(rows.flatMap((row) => "target" in row.request ? [row.request.entryId] : []));
  // Användartestet 2026-11-12: en direktanmäld i en klass med masstart får masstartens tid, som på servern.
  const massStarts = new Map((pkg.massStarts ?? []).map((row) => [row.classId, row.startTime]));
  const newEntries = rows.flatMap((row) => "target" in row.request ? [] : [{ id: row.requestId, raceId: snapshot.race.id,
    classId: row.request.classId, givenName: row.request.givenName, familyName: row.request.familyName,
    ...(row.request.organisationName ? { organisationName: row.request.organisationName } : {}),
    ...(massStarts.has(row.request.classId) ? { fixedStartTime: massStarts.get(row.request.classId)! } : {}) }]);
  // Användartestet 2026-11-12: en okänd bricka som kopplas till en anmäld bedöms mot varianten som stämplingarna passar,
  // som på servern (`linkUnresolvedReadout`). Den tilldelade varianten visas med `linkedVariants`.
  const unassigned = (entry: (typeof snapshot.entries)[number]) => {
    if (!linkedEntries.has(entry.id) || entry.courseVariantCode === undefined) return entry;
    const copy = { ...entry };
    delete (copy as { courseVariantCode?: string }).courseVariantCode;
    return copy;
  };
  return { ...pkg, raceSnapshot: { ...snapshot,
    entries: [...snapshot.entries.map(unassigned), ...newEntries],
    cardAssignments: [...snapshot.cardAssignments.map((assignment) => assignment.active && (linkedEntries.has(assignment.entryId) ||
      added.has(assignment.cardNumber)) ? { ...assignment, active: false } : assignment),
    ...rows.map((row) => ({ id: row.requestId, raceId: snapshot.race.id, cardNumber: row.request.cardNumber, active: true,
      entryId: "target" in row.request ? row.request.entryId : row.requestId }))] } };
}

/** De anmälda som brickor kopplats till här, med deras tilldelade variant i paketet (för beskedet om ett variantbyte). */
export function linkedVariants(pkg: ReadoutPackage, registrations: readonly QueuedRegistration[]): ReadonlyMap<string, string> {
  const entries = new Map(pkg.raceSnapshot.entries.map((entry) => [entry.id, entry]));
  return new Map(registrations.flatMap((row) => {
    const code = row.status !== "rejected" && "target" in row.request ? entries.get(row.request.entryId)?.courseVariantCode : undefined;
    return code && "target" in row.request ? [[row.request.entryId, code] as const] : [];
  }));
}

/**
 * Bedömer avläsningen lokalt mot det senast hämtade paketet med samma
 * resultatmotor som servern. Serverns svar är det som gäller. `local` är tidigare
 * avläsningar i den här webbläsaren: en stafettsträckas start är föregående sträckas mål.
 */
export function evaluateLocally(payload: SportidentReadoutPayload, pkg: ReadoutPackage,
  local: readonly SportidentReadoutPayload[] = [], readAt?: string, assignedVariants?: ReadonlyMap<string, string>): LocalVerdict {
  // Lästid (när avläsningen togs emot), check och clear: gamla stämplingar på en oröjd bricka räknas inte (PLAN.md steg 31),
  // som på servern.
  const readout = {
    cardNumber: payload.cardNumber,
    ...(payload.startPunchedAt ? { startPunchedAt: payload.startPunchedAt } : {}),
    ...(payload.finishPunchedAt ? { finishPunchedAt: payload.finishPunchedAt } : {}),
    ...(payload.checkPunchedAt ? { checkPunchedAt: payload.checkPunchedAt } : {}),
    ...(payload.clearPunchedAt ? { clearPunchedAt: payload.clearPunchedAt } : {}),
    ...(readAt ? { readAt } : {}),
    punches: payload.punches
  };
  const owner = pkg.raceSnapshot.cardAssignments.find((assignment) => assignment.active && assignment.cardNumber === payload.cardNumber);
  const earlier = local.filter((candidate) => candidate !== payload);
  const sameCard = earlier.filter((candidate) => candidate.cardNumber === payload.cardNumber);
  const ownerEntry = owner ? pkg.raceSnapshot.entries.find((candidate) => candidate.id === owner.entryId) : undefined;
  // Samma regel som servern: brickan har använts i ett nytt lopp efter förra avläsningens mål.
  const differsLocally = sameCard.some((candidate) => !samePayloadContent(candidate, payload) && laterRunThan(candidate, payload));
  const readOutByOwner = owner !== undefined && (pkg.readOutEntryIds ?? []).includes(owner.entryId) && sameCard.length === 0;
  // Steg 50: teamsprint med utläsning efter varje sträcka – samma bricka läses ut efter varje sträcka och fördelas på löparens
  // sträckor (samma regel som servern), i stället för att räknas som en lånad bricka.
  const sprintRouting = ownerEntry?.teamSprint?.mode === "EACH_LEG" ? routeTeamSprintLocally(pkg, [...sameCard, payload]) : undefined;
  const sprintTarget = sprintRouting?.last?.target;
  const alreadyReadOutBy = !sprintRouting && ownerEntry && (differsLocally || readOutByOwner) ? { entryId: ownerEntry.id, classId: ownerEntry.classId,
    name: `${ownerEntry.givenName} ${ownerEntry.familyName}`.trim(),
    className: pkg.raceSnapshot.classes.find((candidate) => candidate.id === ownerEntry.classId)?.name ?? "", certain: differsLocally }
    : undefined;
  // Kontraktets valfria fält tillåter uttryckligt undefined; resultatmotorn läser dem inte.
  const snapshot = sprintRouting ? withLayout(relaySnapshot(pkg, sprintTarget ?? owner!.entryId, earlier), sprintRouting.last?.layout)
    : owner ? relaySnapshot(pkg, owner.entryId, earlier) : pkg.raceSnapshot as RaceSnapshot;
  const route = sprintRouting?.last?.route;
  const teamSprintProblem: LocalVerdict["teamSprintProblem"] = route?.kind === "ALL_READ" ? { kind: "ALL_READ" }
    : route?.kind === "EARLIER_FINISH" ? { kind: "EARLIER_FINISH",
      leg: ownerEntry?.teamSprint?.mode === "EACH_LEG" ? legOf(pkg, ownerEntry.teamSprint.legEntryIds[route.part - 1]!) : route.part } : undefined;
  const result: EvaluationResult = sprintRouting ? (sprintTarget ? evaluateReadoutForEntry(readout, snapshot, sprintTarget)
    : { status: "UNKNOWN_CARD", reason: "UNKNOWN_CARD", missingControls: [], extraPunches: [], splits: [] })
    : evaluateCardReadout(readout, snapshot);
  const variant = result.entryId ? courseVariantForReadout(readout, snapshot) : undefined;
  const assignedCode = result.entryId ? assignedVariants?.get(result.entryId) : undefined;
  const variantChange = assignedCode && variant && variant.code !== assignedCode ? { assignedCode, fittingCode: variant.code } : undefined;
  const wrongMap = result.status === "MP" && result.entryId && !sprintRouting ? wrongMapVariants(readout, snapshot, result.entryId) : undefined;
  const excludedVariant = result.status === "MP" && result.entryId && !sprintRouting ? excludedVariantsFitting(readout, snapshot, result.entryId) : undefined;
  const entry = result.entryId ? pkg.raceSnapshot.entries.find((candidate) => candidate.id === result.entryId) : undefined;
  const raceClass = result.classId ? pkg.raceSnapshot.classes.find((candidate) => candidate.id === result.classId) : undefined;
  const localTeam = result.entryId && result.status !== "UNKNOWN_CARD" ? localRelay(pkg, result.entryId, { status: result.status,
    ...(result.elapsedMs !== undefined ? { elapsedMs: result.elapsedMs } : {}) }, earlier) : undefined;
  // Steg 48: teamsprint (efter sista sträckan) – saknas växlingsstämplingar på brickan sägs det tydligt (ADR-0174 beslut 7).
  const sprint = entry?.teamSprint;
  const missing = sprint && sprint.mode !== "EACH_LEG" && localTeam ? teamSprintChangeoverProblem(readout, { ...sprint, part: sprint.parts,
    endsAtFinish: localTeam.legs.at(-1) === localTeam.legCount }) : undefined;
  // Steg 50: vilken av löparens sträckor utläsningen gällde, och sträckor vars utläsning saknas (glömd utläsning).
  const part = sprint?.mode === "EACH_LEG" ? sprint.part : undefined;
  const ownerSprint = ownerEntry?.teamSprint?.mode === "EACH_LEG" ? ownerEntry.teamSprint : undefined;
  const missingLegs = route?.kind === "LEGS" && ownerSprint ? route.missing.map((index) => legOf(pkg, ownerSprint.legEntryIds[index - 1]!)) : [];
  const relay = localTeam ? { ...localTeam, ...(missing ? { changeoverMissing: missing } : {}),
    ...(part !== undefined && entry ? { legs: [localTeam.leg], teamSprint: { part, runner: `${entry.givenName} ${entry.familyName}`.trim(), missingLegs } } : {}) }
    : undefined;
  const punchList = result.status === "MP" || result.status === "UNKNOWN_CARD"
    ? cardPunchList(readout, snapshot, result.entryId, pkg.event.timeZone) : undefined;
  const ignoredPunches = prepareReadoutForEvaluation(readout, snapshot).ignoredPunches;
  const startNote = entry && raceClass && !relay ? startPunchNote({ startRule: raceClass.startRule, fixedStartTime: entry.fixedStartTime,
    startPunchedAt: payload.startPunchedAt }) : undefined;
  return {
    ...(relay ? { relay } : {}),
    status: result.status,
    reason: result.reason,
    ...(entry ? { entryId: entry.id, name: `${entry.givenName} ${entry.familyName}`.trim() } : {}),
    ...(entry?.organisationName ? { club: entry.organisationName } : {}),
    ...(raceClass ? { className: raceClass.name } : {}),
    ...(variant ? { variant } : {}),
    ...(variantChange ? { variantChange } : {}),
    ...(wrongMap ? { wrongMap } : {}),
    ...(excludedVariant ? { excludedVariant } : {}),
    ...(result.elapsedMs !== undefined ? { elapsedMs: result.elapsedMs } : {}),
    ...(result.rogaining ? { rogaining: result.rogaining } : {}),
    ...(startNote ? { startNote } : {}),
    ...(owner?.rental ? { rental: true } : {}),
    ...(punchList ? { punchList } : {}),
    ...(ignoredPunches > 0 ? { ignoredPunches } : {}),
    ...(okWithoutSplits(result, snapshot) ? { splitsMissing: true as const } : {}),
    ...(alreadyReadOutBy ? { alreadyReadOutBy } : {}),
    ...(teamSprintProblem ? { teamSprintProblem } : {}),
    missingControls: result.missingControls,
    splits: result.splits.map((split) => ({ controlCode: split.controlCode, elapsedMs: split.elapsedMs, legMs: split.legMs }))
  };
}

/** Ögonblicksbilden med teamsprintens delning för utläsningen (steg 50). */
function withLayout(snapshot: RaceSnapshot, layout: ReadonlyMap<string, TeamSprintEachLegPart> | undefined): RaceSnapshot {
  if (!layout) return snapshot;
  return { ...snapshot, entries: snapshot.entries.map((entry) => layout.has(entry.id) ? { ...entry, teamSprint: layout.get(entry.id)! } : entry) };
}

/** Sträckans nummer för en sträcklöpare. */
function legOf(pkg: ReadoutPackage, entryId: string): number {
  for (const team of pkg.relay?.teams ?? []) {
    const leg = team.legs.find((candidate) => candidate.entryId === entryId);
    if (leg) return leg.leg;
  }
  return 0;
}

