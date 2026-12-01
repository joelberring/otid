import { and, asc, count, eq, sql } from "drizzle-orm";
import { schema, type Database } from "@o-tid/database";
import { entryRegistrationClassesResponseSchema, entryRegistrationRequestSchema,
  entryRegistrationIdempotencyKeySchema, entryRegistrationResponseSchema } from "@o-tid/contracts";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { lockRaceForMutation, lockRaceForSnapshot } from "./concurrency";
import { canAddClassEntry } from "./class-capacity-guard";
import { assignLateStartTime } from "./start-draw-basis";
import { leastUsedVariantForClass } from "./course-variants";
import { bumpReadoutPackageVersion } from "./snapshot";
import { activeCardHolder, assignCard, linkUnresolvedReadout, type LinkedReadout } from "./card-assignment";

type Authentication = RaceSessionProof;

export async function listEntryRegistrationClassesAsAdmin(db: Database, input: Authentication, now = new Date()) {
  return db.transaction(async (tx) => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const race = await lockRaceForSnapshot(tx, input.raceId);
    const [event] = await tx.select({ timeZone: schema.events.timeZone })
      .from(schema.races).innerJoin(schema.events, eq(schema.events.id, schema.races.eventId))
      .where(eq(schema.races.id, input.raceId));
    if (!event) throw new Error("Tävlingens tidszon saknas");
    const classes = await tx.select({ id: schema.classes.id, name: schema.classes.name,
      courseVersionId: schema.classes.courseVersionId, startRule: schema.classes.startRule
    }).from(schema.classes).innerJoin(schema.courseVersions, eq(schema.courseVersions.id, schema.classes.courseVersionId))
      .innerJoin(schema.courses, eq(schema.courses.id, schema.courseVersions.courseId))
      .where(and(eq(schema.classes.raceId, input.raceId), eq(schema.courses.raceId, input.raceId)))
      .orderBy(asc(schema.classes.name), asc(schema.classes.id)).limit(1_001);
    return { status: "ok" as const, response: entryRegistrationClassesResponseSchema.parse({
      formatVersion: 1, raceId: input.raceId, snapshotVersion: race.snapshotVersion, timeZone: event.timeZone, classes
    }) };
  });
}

function response(row: typeof schema.entryRegistrationRequests.$inferSelect, replayed: boolean, courseVariantCode: string | null) {
  const intent = entryRegistrationRequestSchema.parse(row.request);
  return entryRegistrationResponseSchema.parse({ formatVersion: 1, replayed, requestId: row.requestId,
    raceId: row.raceId, entryId: row.entryId, entryVersion: 1, classId: intent.classId,
    givenName: intent.givenName, familyName: intent.familyName, organisationName: intent.organisationName,
    cardNumber: intent.cardNumber, assignmentId: row.assignmentId,
    fixedStartTime: row.assignedStartTime?.toISOString() ?? intent.fixedStartTime, startTimeAssigned: row.assignedStartTime !== null,
    snapshotVersionBefore: row.snapshotVersionAfter - 1, snapshotVersionAfter: row.snapshotVersionAfter,
    createdAt: row.createdAt.toISOString(), ...(courseVariantCode ? { courseVariantCode } : {}),
    ...((row.outcome as { linkedReadout?: LinkedReadout } | null)?.linkedReadout
      ? { linkedReadout: (row.outcome as { linkedReadout: LinkedReadout }).linkedReadout } : {}) });
}

/**
 * Anmäler en deltagare. I en lottad klass med minutstart ger appen första lediga
 * vakanta tid efter nu (annars första lediga minut efter klassens sista start),
 * i en masstartsklass masstartens tid (PLAN.md steg 9). Admin anger då ingen tid.
 */
export async function registerEntryAsAdmin(db: Database,
  input: Authentication & { idempotencyKey: string | null; request: unknown }, now = new Date()) {
  const key = entryRegistrationIdempotencyKeySchema.safeParse(input.idempotencyKey);
  const parsed = entryRegistrationRequestSchema.safeParse(input.request);
  if (!key.success || !parsed.success) return { status: "invalid-request" as const };
  const intent = parsed.data;
  const requestId = key.data.slice("entry-registration:".length);
  const authentication = { ...input, role: "ADMIN" as const, requireCsrf: true };
  const preflight = await requireRaceRole(db, authentication, now);
  if (preflight.status !== "authenticated") return preflight;
  return db.transaction(async (tx) => {
    const auth = await requireRaceRole(tx, authentication, now, "update");
    if (auth.status !== "authenticated") return auth;
    const race = await lockRaceForMutation(tx, input.raceId);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${requestId}, 0))`);
    const [existing] = await tx.select().from(schema.entryRegistrationRequests).where(eq(schema.entryRegistrationRequests.requestId, requestId));
    if (existing) {
      if (existing.raceId !== input.raceId || existing.actorAccountId !== auth.principal.accountId ||
        JSON.stringify(entryRegistrationRequestSchema.parse(existing.request)) !== JSON.stringify(intent)) return { status: "conflict" as const };
      // Varianten som deltagaren har nu (den som gavs vid anmälan, om ingen ändrat den).
      const [entry] = await tx.select({ code: schema.entries.courseVariantCode }).from(schema.entries).where(eq(schema.entries.id, existing.entryId));
      return { status: "registered" as const, response: response(existing, true, entry?.code ?? null) };
    }
    if (race.snapshotVersion >= 2_147_483_647) return { status: "conflict" as const };
    const [raceClass] = await tx.select({ id: schema.classes.id, startRule: schema.classes.startRule,
      courseVersionId: schema.classes.courseVersionId, startDrawId: schema.classes.startDrawId }).from(schema.classes)
      .innerJoin(schema.courseVersions, eq(schema.courseVersions.id, schema.classes.courseVersionId))
      .innerJoin(schema.courses, eq(schema.courses.id, schema.courseVersions.courseId))
      .where(and(eq(schema.classes.id, intent.classId), eq(schema.classes.raceId, input.raceId), eq(schema.courses.raceId, input.raceId)));
    if (!raceClass || raceClass.startRule !== intent.expectedStartRule || raceClass.courseVersionId !== intent.expectedCourseVersionId) {
      return { status: "conflict" as const };
    }
    // Minutstart utan angiven tid (PLAN.md steg 24): en lottad klass ger första lediga tid; en klass som inte är lottad
    // än får tiden när den lottas.
    const drawnLate = raceClass.startRule === "FIXED" && intent.fixedStartTime === null && raceClass.startDrawId !== null;
    const [total] = await tx.select({ value: count() }).from(schema.entries).where(eq(schema.entries.raceId, input.raceId));
    if (!total || total.value >= 10_000) return { status: "conflict" as const };
    // Översynen 2026-11-02 (`card-assignment.ts`): bara en aktiv koppling hindrar; inaktiv historik gör det inte.
    if (intent.cardNumber && await activeCardHolder(tx, input.raceId, intent.cardNumber)) return { status: "conflict" as const };
    if (!await canAddClassEntry(tx, input.raceId, intent.classId)) return { status: "conflict" as const };
    const assignedStartTime = drawnLate ? await assignLateStartTime(tx, input.raceId, intent.classId, now) : null;
    if (drawnLate && assignedStartTime === null) throw new Error("Lottad klass saknar plan");
    const fixedStartTime = assignedStartTime ?? (intent.fixedStartTime ? new Date(intent.fixedStartTime) : null);
    // Efteranmäld i en gafflad klass får den minst använda varianten (ADR-0169 beslut 2), samma ordning som klassens
    // reservkartor trycks i (`nextCourseVariants`, Kartor till starten).
    const courseVariantCode = await leastUsedVariantForClass(tx, input.raceId, intent.classId);
    // ADR-0170 tillägg 2026-12-01: "Betald på plats" vid efteranmälan gäller bara när tävlingen har "Betalning på plats".
    const [settings] = intent.paidOnSite ? await tx.select({ paidOnSite: schema.races.paidOnSite }).from(schema.races)
      .where(eq(schema.races.id, input.raceId)) : [];
    const paidOnSite = settings?.paidOnSite === true;
    const [entry] = await tx.insert(schema.entries).values({ raceId: input.raceId, classId: intent.classId,
      givenName: intent.givenName, familyName: intent.familyName, organisationName: intent.organisationName,
      fixedStartTime, courseVariantCode, version: 1,
      // Vald ur löpardatabasen (PLAN.md steg 29): Eventors id följer med till IOF-exporten.
      eventorPersonId: intent.eventorPersonId ?? null, eventorOrganisationId: intent.eventorOrganisationId ?? null,
      ...(paidOnSite ? { paidOnSiteAt: now, paidOnSiteByAccountId: auth.principal.accountId } : {}) })
      .returning({ id: schema.entries.id });
    if (!entry) throw new Error("Deltagaren kunde inte sparas");
    let assignmentId: string | null = null;
    let linkedReadout: LinkedReadout | null = null;
    if (intent.cardNumber) {
      assignmentId = (await assignCard(tx, { raceId: input.raceId, entryId: entry.id, cardNumber: intent.cardNumber })).assignmentId;
      // Brickan kan redan ha lästs ut som okänd (efteranmäld som redan sprungit): kopplas och räknas direkt.
      linkedReadout = await linkUnresolvedReadout(tx, { raceId: input.raceId, entryId: entry.id, cardNumber: intent.cardNumber,
        actorAccountId: auth.principal.accountId, detectVariant: true });
    }
    const snapshotVersionAfter = race.snapshotVersion + 1;
    await bumpReadoutPackageVersion(tx, input.raceId);
    const [saved] = await tx.insert(schema.entryRegistrationRequests).values({ requestId, raceId: input.raceId,
      actorAccountId: auth.principal.accountId, entryId: entry.id, assignmentId, request: intent,
      snapshotVersionAfter, assignedStartTime, createdAt: now,
      outcome: linkedReadout ? { linkedReadout: { ...linkedReadout } } : null }).returning();
    if (!saved) throw new Error("Registreringsjournalen kunde inte sparas");
    await tx.insert(schema.auditEvents).values({ raceId: input.raceId, entityType: "entry", entityId: entry.id,
      action: "ENTRY_REGISTERED_BY_ADMIN", actorKind: "USER_ACCOUNT",
      actorId: auth.principal.accountId, requestId, before: { snapshotVersion: race.snapshotVersion },
      after: { classId: intent.classId, assignmentId, entryVersion: 1, snapshotVersion: snapshotVersionAfter,
        fixedStartTime: fixedStartTime?.toISOString() ?? null, startTimeAssigned: assignedStartTime !== null, courseVariantCode,
        ...(linkedReadout ? { linkedRevision: linkedReadout.revision } : {}), ...(paidOnSite ? { paidOnSite: true } : {}) } });
    return { status: "registered" as const, response: response(saved, false, courseVariantCode) };
  });
}
