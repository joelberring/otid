import { and, desc, eq, isNotNull } from "drizzle-orm";
import {
  raceFeeApplyResponseSchema, raceFeeFetchRequestSchema, raceFeeSettingsRequestSchema, raceFeesResponseSchema, type FeeEntry,
  type RaceFeeApplyResponse, type RaceFeesResponse
} from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { decodeIofXml, IofValidationError, parseIofXml } from "@o-tid/iof-xml";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { lockRaceForMutation } from "./concurrency";
import { clientForLink, upstreamOutcome, type EventorRuntime } from "./eventor-link";
import { entriesInResultFile, loadRaceFees, type OwnerEffectiveFees } from "./race-fees";
import { applyEntryListFees, applyEventorFees, applyStoredFees, type FeeApplyReport } from "./race-fees-import";
import type { EventorProjection } from "./source-sync-model";
import { UUID_PATTERN as uuid } from "./serialization";

/**
 * Avgifterna i arbetsytan (migration 0163): översikten per klubb och totalt, inställningarna (klassens avgift för anmälningar i
 * O-Tid, påslag, hyrbricka) och att hämta avgifterna i efterhand (ur sparade filer, ur en ny anmälningslista eller från
 * Eventor). Bara administratören. Att hämta avgifterna ändrar inget annat på deltagarna och ger samma resultat igen.
 */
type Authentication = RaceSessionProof;
type Failure = { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function lines(owner: OwnerEffectiveFees): FeeEntry["lines"] {
  const line = (fee: OwnerEffectiveFees["fees"][number], service: boolean) => ({ name: fee.name, amountMinor: fee.amountMinor, late: fee.late,
    feeId: fee.feeId ?? null, paidAmountMinor: fee.paidAmountMinor ?? null, service });
  return [...owner.fees.map(fee => line(fee, false)), ...owner.services.flatMap(service => service.fees.map(fee => line(fee, true)))].slice(0, 40);
}

async function overview(tx: Transaction, raceId: string): Promise<RaceFeesResponse> {
  const fees = await loadRaceFees(tx, raceId);
  const inFile = await entriesInResultFile(tx, raceId);
  const entryRows = await tx.select({ id: schema.entries.id, givenName: schema.entries.givenName, familyName: schema.entries.familyName,
    club: schema.entries.organisationName, className: schema.classes.name, teamId: schema.entries.teamId, struckAt: schema.entries.struckAt,
    withdrawalKind: schema.entries.withdrawalKind }).from(schema.entries).innerJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
    .where(eq(schema.entries.raceId, raceId));
  const teamRows = await tx.select({ id: schema.teams.id, name: schema.teams.name, club: schema.teams.organisationName, className: schema.classes.name })
    .from(schema.teams).innerJoin(schema.classes, eq(schema.classes.id, schema.teams.classId)).where(eq(schema.teams.raceId, raceId));
  const entries: FeeEntry[] = [];
  for (const row of entryRows) {
    const owner = fees.entries.get(row.id)!;
    const lateWithdrawal = row.struckAt !== null && row.withdrawalKind === "LATE";
    // Strukna utan avgiftsplikt och lagmedlemmar utan egna avgifter står inte i översikten.
    if ((row.struckAt !== null && !lateWithdrawal) || (row.teamId && owner.fees.length + owner.services.length === 0)) continue;
    entries.push({ id: row.id, kind: "ENTRY", name: `${row.givenName} ${row.familyName}`.slice(0, 240), club: row.club, className: row.className,
      origin: owner.origin, inResultFile: inFile.has(row.id), lateWithdrawal, rentalAdded: owner.rentalAdded, totalMinor: owner.totalMinor,
      paidMinor: owner.paidMinor, lines: lines(owner) });
  }
  // Ett lag är med i resultatfilen när någon i laget är det.
  const teamInFile = new Set(entryRows.filter(row => row.teamId && inFile.has(row.id)).map(row => row.teamId!));
  for (const team of teamRows) {
    const owner = fees.teams.get(team.id)!;
    entries.push({ id: team.id, kind: "TEAM", name: team.name, club: team.club, className: team.className, origin: owner.origin,
      inResultFile: teamInFile.has(team.id), lateWithdrawal: false, rentalAdded: false, totalMinor: owner.totalMinor, paidMinor: owner.paidMinor,
      lines: lines(owner) });
  }
  entries.sort((left, right) => (left.club ?? "￿").localeCompare(right.club ?? "￿", "sv") || left.name.localeCompare(right.name, "sv"));
  const clubs = new Map<string, { club: string | null; count: number; totalMinor: number; paidMinor: number }>();
  for (const entry of entries.filter(row => row.inResultFile)) {
    const key = entry.club ?? "";
    const club = clubs.get(key) ?? { club: entry.club, count: 0, totalMinor: 0, paidMinor: 0 };
    club.count += 1; club.totalMinor += entry.totalMinor; club.paidMinor += entry.paidMinor;
    clubs.set(key, club);
  }
  const counted = [...clubs.values()];
  const storedCount = (await tx.select({ id: schema.importFiles.id }).from(schema.importFiles)
    .where(and(eq(schema.importFiles.raceId, raceId), eq(schema.importFiles.kind, "EntryList")))).length;
  const [link] = await tx.select({ eventId: schema.raceEventorLinks.eventId }).from(schema.raceEventorLinks)
    .where(eq(schema.raceEventorLinks.raceId, raceId));
  const [snapshot] = await tx.select({ projection: schema.sourceSnapshots.projection }).from(schema.sourceSnapshots)
    .where(and(eq(schema.sourceSnapshots.raceId, raceId), eq(schema.sourceSnapshots.source, "EVENTOR"), isNotNull(schema.sourceSnapshots.appliedAt)))
    .orderBy(desc(schema.sourceSnapshots.appliedAt)).limit(1);
  const projection = snapshot?.projection as unknown as EventorProjection | undefined;
  return raceFeesResponseSchema.parse({ formatVersion: 1, raceId, currency: fees.settings.currency,
    lateSurchargeMinor: fees.settings.lateSurchargeMinor, rentalCardFeeMinor: fees.settings.rentalCardFeeMinor,
    classes: fees.classes.map(row => ({ classId: row.classId, className: row.className, amountMinor: row.amountMinor, effectiveMinor: row.effectiveMinor,
      base: row.base ? { name: row.base.name, amountMinor: row.base.amountMinor, feeId: row.base.feeId ?? null, from: row.base.from } : null })),
    clubs: counted.sort((left, right) => (left.club ?? "￿").localeCompare(right.club ?? "￿", "sv")),
    totals: { count: counted.reduce((sum, row) => sum + row.count, 0), totalMinor: counted.reduce((sum, row) => sum + row.totalMinor, 0),
      paidMinor: counted.reduce((sum, row) => sum + row.paidMinor, 0) },
    entries,
    sources: { storedEntryLists: storedCount, eventorLinked: !!link?.eventId,
      eventorFeesUnavailable: projection?.kind === "EVENTOR" && !projection.entryFees } });
}

/** Avgiftsöversikten: per klubb, totalt och per anmälan, med klassernas avgifter och inställningarna. */
export async function getRaceFeesAsAdmin(db: Database, input: Authentication, now = new Date())
  : Promise<Failure | { status: "ok"; response: RaceFeesResponse }> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    return { status: "ok" as const, response: await overview(tx, auth.principal.raceId) };
  }, { isolationLevel: "repeatable read" });
}

/** Påslag, hyrbricka och klassernas avgift för anmälningar i O-Tid. */
export async function saveRaceFeeSettingsAsAdmin(db: Database, input: Authentication & { request: unknown }, now = new Date())
  : Promise<Failure | { status: "ok"; response: RaceFeesResponse }> {
  const parsed = raceFeeSettingsRequestSchema.safeParse(input.request);
  if (!parsed.success || !uuid.test(input.raceId)) return { status: "invalid-request" };
  const intent = parsed.data;
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN", requireCsrf: true }, now, "update");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    await lockRaceForMutation(tx, raceId);
    const classIds = new Set((await tx.select({ id: schema.classes.id }).from(schema.classes).where(eq(schema.classes.raceId, raceId))).map(row => row.id));
    if (intent.classes.some(row => !classIds.has(row.classId))) return { status: "invalid-request" as const };
    const values = { lateSurchargeMinor: intent.lateSurchargeMinor, rentalCardFeeMinor: intent.rentalCardFeeMinor, updatedAt: now,
      updatedByAccountId: auth.principal.accountId };
    await tx.insert(schema.raceFeeSettings).values({ raceId, ...values }).onConflictDoUpdate({ target: schema.raceFeeSettings.raceId, set: values });
    for (const row of intent.classes) {
      await tx.insert(schema.classFees).values({ classId: row.classId, raceId, amountMinor: row.amountMinor, updatedAt: now })
        .onConflictDoUpdate({ target: schema.classFees.classId, set: { amountMinor: row.amountMinor, updatedAt: now } });
    }
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "race", entityId: raceId, action: "RACE_FEE_SETTINGS_SAVED_BY_ADMIN",
      actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId, after: intent as unknown as Record<string, unknown>, createdAt: now });
    return { status: "ok" as const, response: await overview(tx, raceId) };
  });
}

function receipt(raceId: string, source: RaceFeeApplyResponse["source"], report: FeeApplyReport, sourcesWithFees: number): RaceFeeApplyResponse {
  return raceFeeApplyResponseSchema.parse({ formatVersion: 1, raceId, source, sourcesWithFees, matched: report.matched, fees: report.fees,
    unmatchedCount: report.unmatchedCount, unmatched: report.unmatched.map(name => name.slice(0, 400)) });
}

async function applyAsAdmin(db: Database, input: Authentication, now: Date, source: RaceFeeApplyResponse["source"],
  run: (tx: Transaction, raceId: string) => Promise<{ report: FeeApplyReport; sourcesWithFees: number }>)
  : Promise<Failure | { status: "ok"; response: RaceFeeApplyResponse }> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN", requireCsrf: true }, now, "update");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    await lockRaceForMutation(tx, raceId);
    const { report, sourcesWithFees } = await run(tx, raceId);
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "race", entityId: raceId, action: "RACE_FEES_FETCHED_BY_ADMIN",
      actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId,
      after: { source, sourcesWithFees, matched: report.matched, fees: report.fees, unmatched: report.unmatchedCount }, createdAt: now });
    return { status: "ok" as const, response: receipt(raceId, source, report, sourcesWithFees) };
  });
}

/**
 * "Hämta avgifter ur sparade Eventor-filer" och "Hämta avgifter från Eventor". Bara avgifterna ändras (inga deltagare läggs
 * till, tas bort eller ändras), och samma källa ger samma avgifter om knappen trycks igen.
 */
export async function fetchRaceFeesAsAdmin(db: Database, input: Authentication & { request: unknown }, runtime: EventorRuntime, now = new Date())
  : Promise<Failure | { status: "eventor"; outcome: "NOT_CONFIGURED" | "NO_KEY" | "KEY_UNREADABLE" | "NO_EVENT" | "REJECTED" | "UNAVAILABLE" | "NOT_FOUND" }
    | { status: "ok"; response: RaceFeeApplyResponse }> {
  const parsed = raceFeeFetchRequestSchema.safeParse(input.request);
  if (!parsed.success || !uuid.test(input.raceId)) return { status: "invalid-request" };
  if (parsed.data.source === "STORED") {
    return applyAsAdmin(db, input, now, "STORED", async (tx, raceId) => {
      const stored = await applyStoredFees(tx, raceId, now);
      return { report: stored, sourcesWithFees: stored.files };
    });
  }
  const auth = await requireRaceRole(db, { ...input, role: "ADMIN", requireCsrf: true }, now);
  if (auth.status !== "authenticated") return auth;
  const [link] = await db.select().from(schema.raceEventorLinks).where(eq(schema.raceEventorLinks.raceId, input.raceId));
  const client = clientForLink(link, input.raceId, runtime);
  if (client.outcome !== "OK") return { status: "eventor", outcome: client.outcome };
  if (!link?.eventId) return { status: "eventor", outcome: "NO_EVENT" };
  let fetched, list;
  try {
    fetched = await client.client.classesAndEntries(link.eventId);
    list = await client.client.entryFees(link.eventId);
  } catch (error) { return { status: "eventor", outcome: upstreamOutcome(error) }; }
  const projection: EventorProjection = { kind: "EVENTOR",
    event: { id: link.eventId, name: link.eventName ?? "", date: link.eventDate ?? "", clock: null, form: "INDIVIDUAL" },
    classes: fetched.classes.map(row => ({ id: row.id, name: row.name, cancelled: row.cancelled })),
    entries: fetched.entries.entries.map(entry => ({ id: entry.id, classId: entry.classId, givenName: entry.givenName, familyName: entry.familyName,
      club: entry.club?.name ?? null, cardNumber: entry.cardNumber ?? null, personId: entry.personId ?? null, clubId: entry.club?.id ?? null,
      ...(entry.feeIds ? { feeIds: entry.feeIds } : {}) })),
    teams: fetched.entries.teams.map(team => ({ id: team.id, classId: team.classId, name: team.name, club: team.club?.name ?? null, runners: [],
      ...(team.feeIds ? { feeIds: team.feeIds } : {}) })),
    entryFees: list };
  return applyAsAdmin(db, input, now, "EVENTOR", async (tx, raceId) => ({ report: await applyEventorFees(tx, raceId, projection, now),
    sourcesWithFees: list.length > 0 ? 1 : 0 }));
}

/** "Läs in avgifter ur Eventors anmälningslista": en IOF XML EntryList där bara avgifterna läses (deltagarna ändras inte). */
export async function importRaceFeesFromEntryListAsAdmin(db: Database, input: Authentication & { xmlBytes: Uint8Array }, now = new Date())
  : Promise<Failure | { status: "invalid-iof-xml"; issues: readonly string[] } | { status: "ok"; response: RaceFeeApplyResponse }> {
  const decoded = decodeIofXml(input.xmlBytes);
  if ("issue" in decoded) return { status: "invalid-iof-xml", issues: [decoded.issue] };
  let parsed;
  try { parsed = parseIofXml(decoded.xml); }
  catch (error) { if (error instanceof IofValidationError) return { status: "invalid-iof-xml", issues: error.issues }; throw error; }
  if (parsed.kind !== "EntryList") return { status: "invalid-iof-xml", issues: ["Filen är ingen anmälningslista (EntryList)"] };
  const entryList = parsed;
  return applyAsAdmin(db, input, now, "FILE", async (tx, raceId) => {
    const report = await applyEntryListFees(tx, raceId, entryList, now);
    return { report, sourcesWithFees: report.fees > 0 ? 1 : 0 };
  });
}
