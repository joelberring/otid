import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { schema } from "@o-tid/database";
import type { EventorEntryFee } from "@o-tid/eventor";
import { parseIofXml, type EntryListImport, type IofAssignedFee } from "@o-tid/iof-xml";
import type { DbExecutor } from "./snapshot";
import { normalized, type EventorProjection } from "./source-sync-model";
import { replaceOwnerFees, storeImportedClassFee, type OwnerFees } from "./race-fees";

/**
 * Avgifterna ur en källa till tävlingens anmälningar, utan att något annat på deltagarna ändras (migration 0163). Används när
 * anmälningslistan läses in, vid Eventor-uppdateringen och för att i efterhand hämta avgifterna till en tävling som lästes in
 * före avgifterna (Stockholm by Night 2026-12-09): ur de sparade filerna, ur en ny fil eller direkt från Eventor.
 *
 * Anmälan hittas på källans id (IOF eller Eventor; Eventors IOF-export och API har samma anmälnings-id), annars på Eventors
 * person-id i samma klass, annars på namn i samma klass när det bara finns en sådan.
 */
export interface FeeApplyReport {
  /** Anmälningar och lag som fick avgifter. */
  readonly matched: number;
  /** Källans anmälningar som inte finns i tävlingen (namn), högst 50. */
  readonly unmatched: readonly string[];
  readonly unmatchedCount: number;
  /** Antal avgifter (AssignedFee, också tjänsternas). */
  readonly fees: number;
}

interface Candidate { id: string; classId: string; className: string; externalSource: string | null; externalId: string | null;
  eventorPersonId: string | null; givenName: string; familyName: string; teamId: string | null; relayLeg: number | null;
  relayLegOrder: number | null }

async function loadCandidates(tx: DbExecutor, raceId: string) {
  const entries: Candidate[] = await tx.select({ id: schema.entries.id, classId: schema.entries.classId, className: schema.classes.name,
    externalSource: schema.entries.externalSource, externalId: schema.entries.externalId, eventorPersonId: schema.entries.eventorPersonId,
    givenName: schema.entries.givenName, familyName: schema.entries.familyName, teamId: schema.entries.teamId, relayLeg: schema.entries.relayLeg,
    relayLegOrder: schema.entries.relayLegOrder }).from(schema.entries).innerJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
    .where(eq(schema.entries.raceId, raceId));
  const teams = await tx.select({ id: schema.teams.id, name: schema.teams.name, className: schema.classes.name,
    externalSource: schema.teams.externalSource, externalId: schema.teams.externalId }).from(schema.teams)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.teams.classId)).where(eq(schema.teams.raceId, raceId));
  const classes = await tx.select({ id: schema.classes.id, name: schema.classes.name, externalSource: schema.classes.externalSource,
    externalId: schema.classes.externalId }).from(schema.classes).where(eq(schema.classes.raceId, raceId));
  return { entries, teams, classes };
}

type Candidates = Awaited<ReturnType<typeof loadCandidates>>;

function findEntry(candidates: Candidates, source: { externalId: string; personId?: string | undefined; givenName: string; familyName: string;
  className: string }): Candidate | undefined {
  const individual = candidates.entries.filter(row => row.teamId === null);
  const byId = individual.filter(row => (row.externalSource === "iof" || row.externalSource === "eventor") && row.externalId === source.externalId);
  if (byId.length === 1) return byId[0];
  const sameClass = individual.filter(row => normalized(row.className) === normalized(source.className));
  const byPerson = source.personId ? sameClass.filter(row => row.eventorPersonId === source.personId) : [];
  if (byPerson.length === 1) return byPerson[0];
  const byName = sameClass.filter(row => normalized(`${row.givenName} ${row.familyName}`) === normalized(`${source.givenName} ${source.familyName}`));
  return byName.length === 1 ? byName[0] : undefined;
}

function findTeam(candidates: Candidates, source: { externalId: string; name: string; className: string }) {
  const byId = candidates.teams.filter(row => (row.externalSource === "iof" || row.externalSource === "eventor") && row.externalId === source.externalId);
  if (byId.length === 1) return byId[0];
  const byName = candidates.teams.filter(row => normalized(row.name) === normalized(source.name) &&
    normalized(row.className) === normalized(source.className));
  return byName.length === 1 ? byName[0] : undefined;
}

/** Bär filen några avgifter alls? En lista utan avgifter (från ett annat program) lämnar sparade avgifter orörda. */
export function entryListHasFees(parsed: EntryListImport): boolean {
  return parsed.entries.some(row => (row.fees?.length ?? 0) + (row.services?.length ?? 0) > 0) ||
    parsed.teams.some(team => (team.fees?.length ?? 0) + (team.services?.length ?? 0) > 0 || team.members.some(member => (member.fees?.length ?? 0) > 0)) ||
    (parsed.classFees?.length ?? 0) > 0;
}

/** IOF-anmälningslistans avgifter (också klassernas Fee). En lista utan avgifter ändrar inget. */
export async function applyEntryListFees(tx: DbExecutor, raceId: string, parsed: EntryListImport, now: Date): Promise<FeeApplyReport> {
  if (!entryListHasFees(parsed)) return { matched: 0, unmatched: [], unmatchedCount: 0, fees: 0 };
  const candidates = await loadCandidates(tx, raceId);
  const unmatched: string[] = [];
  let matched = 0, fees = 0;
  for (const imported of parsed.entries) {
    const entry = findEntry(candidates, { externalId: imported.externalId, personId: imported.personExternalId, givenName: imported.givenName,
      familyName: imported.familyName, className: imported.className });
    if (!entry) { unmatched.push(`${imported.givenName} ${imported.familyName} (${imported.className})`); continue; }
    fees += await replaceOwnerFees(tx, raceId, { entryId: entry.id }, "IOF",
      { fees: imported.fees ?? [], services: imported.services ?? [] }, now);
    matched += 1;
  }
  for (const imported of parsed.teams) {
    const team = findTeam(candidates, { externalId: imported.externalId, name: imported.name, className: imported.className });
    if (!team) { unmatched.push(`${imported.name} (${imported.className})`); continue; }
    fees += await replaceOwnerFees(tx, raceId, { teamId: team.id }, "IOF", { fees: imported.fees ?? [], services: imported.services ?? [] }, now);
    for (const member of imported.members) {
      const entry = candidates.entries.find(row => row.teamId === team.id && row.relayLeg === member.leg && (row.relayLegOrder ?? 1) === member.legOrder);
      if (entry) fees += await replaceOwnerFees(tx, raceId, { entryId: entry.id }, "IOF", { fees: member.fees ?? [], services: [] }, now);
    }
    matched += 1;
  }
  for (const classFee of parsed.classFees ?? []) {
    const byId = candidates.classes.filter(row => (row.externalSource === "iof" || row.externalSource === "eventor") &&
      row.externalId === classFee.classExternalId);
    const raceClass = byId.length === 1 ? byId[0] : candidates.classes.filter(row => normalized(row.name) === normalized(classFee.className))
      .find((_, index, all) => all.length === 1);
    if (raceClass) await storeImportedClassFee(tx, raceId, raceClass.id, classFee.fees, now);
  }
  return { matched, unmatched: unmatched.slice(0, 50), unmatchedCount: unmatched.length, fees };
}

/** Eventors avgifts-id:n → avgifter med belopp ur tävlingens avgiftslista. Okända id:n hoppas över. */
function eventorFees(ids: readonly string[] | undefined, list: readonly EventorEntryFee[]): OwnerFees {
  const byId = new Map(list.map(fee => [fee.id, fee]));
  const fees: IofAssignedFee[] = (ids ?? []).flatMap(id => {
    const fee = byId.get(id);
    if (!fee) return [];
    return [{ fee: { id: fee.id, name: fee.name, ...(fee.amountMinor !== undefined ? { amountMinor: fee.amountMinor } : {}),
      ...(fee.percentage !== undefined ? { percentage: fee.percentage } : {}), ...(fee.currency ? { currency: fee.currency } : {}),
      type: fee.late ? "Late" as const : "Normal" as const } }];
  });
  return { fees, services: [] };
}

/**
 * Eventors avgifter (projektionen från "Uppdatera från Eventor" eller "Hämta avgifter från Eventor"). Utan avgiftslista
 * (`entryFees` saknas: Eventor svarade inte, eller projektionen är från före avgifterna) ändras inget.
 */
export async function applyEventorFees(tx: DbExecutor, raceId: string, projection: EventorProjection, now: Date): Promise<FeeApplyReport> {
  const list = projection.entryFees;
  if (!list) return { matched: 0, unmatched: [], unmatchedCount: 0, fees: 0 };
  const candidates = await loadCandidates(tx, raceId);
  const className = new Map(projection.classes.map(row => [row.id, row.name]));
  const unmatched: string[] = [];
  let matched = 0, fees = 0;
  for (const source of projection.entries) {
    const entry = findEntry(candidates, { externalId: source.id, personId: source.personId ?? undefined, givenName: source.givenName,
      familyName: source.familyName, className: className.get(source.classId) ?? "" });
    if (!entry) { unmatched.push(`${source.givenName} ${source.familyName}`); continue; }
    fees += await replaceOwnerFees(tx, raceId, { entryId: entry.id }, "EVENTOR", eventorFees(source.feeIds, list), now);
    matched += 1;
  }
  for (const source of projection.teams) {
    const team = findTeam(candidates, { externalId: source.id, name: source.name, className: className.get(source.classId) ?? "" });
    if (!team) { unmatched.push(source.name); continue; }
    fees += await replaceOwnerFees(tx, raceId, { teamId: team.id }, "EVENTOR", eventorFees(source.feeIds, list), now);
    matched += 1;
  }
  return { matched, unmatched: unmatched.slice(0, 50), unmatchedCount: unmatched.length, fees };
}

function merge(reports: readonly FeeApplyReport[]): FeeApplyReport {
  const unmatched = [...new Set(reports.flatMap(report => report.unmatched))];
  return { matched: Math.max(0, ...reports.map(report => report.matched)), unmatched: unmatched.slice(0, 50),
    unmatchedCount: Math.max(0, ...reports.map(report => report.unmatchedCount)), fees: reports.reduce((sum, report) => sum + report.fees, 0) };
}

/**
 * "Hämta avgifter ur sparade Eventor-filer": de anmälningslistor (IOF XML) som redan lästs in i tävlingen, äldst först så att
 * den senaste gäller, och därefter den senast godkända Eventor-uppdateringen om den har avgifter. Ändrar bara avgifterna och
 * ger samma resultat om den körs igen. `files` = antal källor som hade avgifter.
 */
export async function applyStoredFees(tx: DbExecutor, raceId: string, now: Date): Promise<FeeApplyReport & { files: number; sources: number }> {
  const files = await tx.select({ xml: schema.importFiles.originalXml }).from(schema.importFiles)
    .where(and(eq(schema.importFiles.raceId, raceId), eq(schema.importFiles.kind, "EntryList"))).orderBy(asc(schema.importFiles.createdAt));
  const reports: FeeApplyReport[] = [];
  let withFees = 0;
  for (const file of files) {
    const parsed = parseIofXml(file.xml);
    if (parsed.kind !== "EntryList" || !entryListHasFees(parsed)) continue;
    withFees += 1;
    reports.push(await applyEntryListFees(tx, raceId, parsed, now));
  }
  const [snapshot] = await tx.select({ projection: schema.sourceSnapshots.projection }).from(schema.sourceSnapshots)
    .where(and(eq(schema.sourceSnapshots.raceId, raceId), eq(schema.sourceSnapshots.source, "EVENTOR"), isNotNull(schema.sourceSnapshots.appliedAt)))
    .orderBy(desc(schema.sourceSnapshots.appliedAt)).limit(1);
  const projection = snapshot?.projection as unknown as EventorProjection | undefined;
  if (projection?.kind === "EVENTOR" && projection.entryFees) {
    withFees += 1;
    reports.push(await applyEventorFees(tx, raceId, projection, now));
  }
  return { ...merge(reports), files: withFees, sources: files.length + (snapshot ? 1 : 0) };
}
