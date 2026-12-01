import { randomUUID } from "node:crypto";
import { and, eq, lt, ne, or, sql } from "drizzle-orm";
import {
  RUNNER_LOOKUP_LIMITS, runnerDatabaseRefreshRequestSchema, runnerDatabaseRefreshResponseSchema,
  type RunnerDatabaseRefreshOutcome, type RunnerDatabaseRefreshResponse
} from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { EventorAdapterError, type EventorClient, type EventorCompetitor } from "@o-tid/eventor";
import { clientForLink, type EventorRuntime } from "./eventor-link";
import { requireRaceRole } from "./race-session";
import { raceOrganisation, RUNNER_DATABASE_JOB_STALE_MS, settings, type Authentication, type Failure } from "./runner-database";

/**
 * Löpardatabasens uppdatering som jobb (PLAN.md steg 29, tillägg 2026-12-01 i ADR-0170 beslut 4). Anropet kontrollerar
 * behörighet (admin, CSRF), startar jobbet och svarar direkt; arbetet körs vidare i serverprocessen och läget står i
 * `runner_database_job` (steg och antal löpare hittills), som webben frågar efter. Ett jobb per klubb åt gången: starten
 * tar raden bara om inget jobb kör (eller det har stått i mer än 20 minuter). Löparna hämtas som zip och tolkas medan de
 * kommer; bara projektionen hålls i minnet. Den gamla databasen ersätts i en transaktion och finns kvar tills den nya är klar.
 */
type Step = "FETCHING" | "UNPACKING" | "SAVING";
type Job = { readonly organisationId: string; readonly runId: string };

const INSERT_BATCH = 1_000;
/** Läget skrivs högst så här ofta medan jobbet arbetar. */
const PROGRESS_INTERVAL_MS = 1_000;

/** Ett nyare jobb har tagit över (det här stod för länge); inget av det här jobbet sparas. */
class SupersededJob extends Error {}

function failureOutcome(error: unknown): RunnerDatabaseRefreshOutcome {
  if (!(error instanceof EventorAdapterError)) return "UNAVAILABLE";
  switch (error.code) {
    case "REJECTED": return "REJECTED";
    case "RESPONSE_TOO_LARGE": return "TOO_LARGE";
    case "TIMEOUT": return "TIMEOUT";
    case "INVALID_XML": return "INVALID";
    default: return "UNAVAILABLE";
  }
}

/** Löpare med samma Eventor-id slås ihop (brickorna läggs ihop); högst 20 brickor per löpare. */
function uniqueCompetitors(competitors: readonly EventorCompetitor[]): EventorCompetitor[] {
  const byPerson = new Map<string, EventorCompetitor>();
  const anonymous: EventorCompetitor[] = [];
  for (const competitor of competitors) {
    if (!competitor.personId) { anonymous.push(competitor); continue; }
    const earlier = byPerson.get(competitor.personId);
    byPerson.set(competitor.personId, earlier
      ? { ...earlier, cardNumbers: [...new Set([...earlier.cardNumbers, ...competitor.cardNumbers])] } : competitor);
  }
  return [...byPerson.values(), ...anonymous].map((competitor) => competitor.cardNumbers.length > RUNNER_LOOKUP_LIMITS.cardsPerRunner
    ? { ...competitor, cardNumbers: competitor.cardNumbers.slice(0, RUNNER_LOOKUP_LIMITS.cardsPerRunner) } : competitor);
}

const jobs = schema.runnerDatabaseJobs;
const mine = (job: Job) => and(eq(jobs.eventorOrganisationId, job.organisationId), eq(jobs.runId, job.runId), eq(jobs.status, "RUNNING"));

/** Tar klubbens jobbrad om inget jobb kör. Ger jobbet, eller undefined när ett annat redan kör. */
async function claim(db: Database, organisationId: string, wholeCountry: boolean, now: Date): Promise<Job | undefined> {
  const runId = randomUUID();
  const values = { runId, status: "RUNNING" as const, step: "FETCHING" as const, competitorCount: 0, wholeCountry, outcome: null,
    startedAt: now, updatedAt: now, finishedAt: null };
  const rows = await db.insert(jobs).values({ eventorOrganisationId: organisationId, ...values })
    .onConflictDoUpdate({ target: jobs.eventorOrganisationId, set: values,
      setWhere: or(ne(jobs.status, "RUNNING"), lt(jobs.startedAt, new Date(now.getTime() - RUNNER_DATABASE_JOB_STALE_MS)))! })
    .returning({ runId: jobs.runId });
  return rows[0]?.runId === runId ? { organisationId, runId } : undefined;
}

/** Skriver steg och antal (utanför transaktionen, så att webben ser det); högst en skrivning åt gången. */
function progressWriter(db: Database, job: Job) {
  let pending: Promise<void> = Promise.resolve();
  let writing = false;
  let lastAt = 0;
  let latest: { step: Step; competitorCount: number } | undefined;
  function write(force: boolean) {
    if (!latest || writing || (!force && Date.now() - lastAt < PROGRESS_INTERVAL_MS)) return;
    const value = latest;
    latest = undefined;
    writing = true;
    lastAt = Date.now();
    pending = db.update(jobs).set({ ...value, updatedAt: new Date() }).where(mine(job)).then(() => undefined,
      (error: unknown) => console.error(`Löpardatabasen: läget kunde inte sparas: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => { writing = false; });
  }
  return {
    report(step: Step, competitorCount: number, force = false) { latest = { step, competitorCount }; write(force); },
    /** Väntar in skrivningen som pågår (före det sista läget). */
    async settle() { await pending; }
  };
}

async function finish(db: Database, job: Job, outcome: RunnerDatabaseRefreshOutcome): Promise<void> {
  const now = new Date();
  await db.update(jobs).set({ status: "FAILED", step: null, outcome, updatedAt: now, finishedAt: now }).where(mine(job));
}

/** Själva jobbet: hämta, tolka, spara. Ett fel blir FAILED med utfallet; inget sparas då. */
async function runJob(db: Database, client: EventorClient, job: Job, input: { raceId: string; accountId: string;
  organisation: { id: string; name: string }; extra: string[]; wholeCountry: boolean }): Promise<void> {
  const progress = progressWriter(db, job);
  let organisations: Awaited<ReturnType<EventorClient["organisations"]>>;
  let competitors: EventorCompetitor[];
  try {
    organisations = await client.organisations();
    const list = await client.competitors(input.wholeCountry ? { wholeCountry: true } : { organisationIds: [input.organisation.id, ...input.extra] },
      (count) => progress.report("UNPACKING", count));
    competitors = uniqueCompetitors(list.competitors);
  } catch (error) {
    if (!(error instanceof EventorAdapterError)) throw error;
    await progress.settle();
    await finish(db, job, failureOutcome(error));
    return;
  }
  progress.report("SAVING", 0, true);
  await progress.settle();
  try {
    await db.transaction(async (tx) => {
      // Nyckeln kan ha bytts till en annan klubb medan Eventor lästes.
      const current = await raceOrganisation(tx, input.raceId);
      const now = new Date();
      if (current?.id !== input.organisation.id) {
        await tx.update(jobs).set({ status: "FAILED", step: null, outcome: "NO_ORGANISATION", updatedAt: now, finishedAt: now }).where(mine(job));
        return;
      }
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`runner-database:${input.organisation.id}`}, 0))`);
      const [still] = await tx.select({ id: jobs.id }).from(jobs).where(mine(job));
      if (!still) throw new SupersededJob();
      const cardCount = competitors.reduce((sum, competitor) => sum + competitor.cardNumbers.length, 0);
      const values = { organisationName: input.organisation.name, extraOrganisationIds: input.extra, wholeCountry: input.wholeCountry,
        competitorCount: competitors.length, cardCount, clubCount: organisations.length, refreshedAt: now };
      const [database] = await tx.insert(schema.runnerDatabases).values({ eventorOrganisationId: input.organisation.id, ...values })
        .onConflictDoUpdate({ target: schema.runnerDatabases.eventorOrganisationId, set: values })
        .returning({ id: schema.runnerDatabases.id });
      if (!database) throw new Error("Löpardatabasen kunde inte sparas");
      await tx.delete(schema.runnerDatabaseCompetitors).where(eq(schema.runnerDatabaseCompetitors.runnerDatabaseId, database.id));
      await tx.delete(schema.runnerDatabaseClubs).where(eq(schema.runnerDatabaseClubs.runnerDatabaseId, database.id));
      for (let offset = 0; offset < organisations.length; offset += INSERT_BATCH) {
        await tx.insert(schema.runnerDatabaseClubs).values(organisations.slice(offset, offset + INSERT_BATCH).map((club) => ({
          runnerDatabaseId: database.id, eventorId: club.id, name: club.name, shortName: club.shortName ?? null, type: club.type })));
      }
      for (let offset = 0; offset < competitors.length; offset += INSERT_BATCH) {
        await tx.insert(schema.runnerDatabaseCompetitors).values(competitors.slice(offset, offset + INSERT_BATCH).map((competitor) => ({
          runnerDatabaseId: database.id, eventorPersonId: competitor.personId ?? null, givenName: competitor.givenName,
          familyName: competitor.familyName, birthYear: competitor.birthYear ?? null, sex: competitor.sex ?? null,
          clubEventorId: competitor.club?.id ?? null, clubName: competitor.club?.name ?? null, clubShortName: competitor.club?.shortName ?? null,
          cardNumbers: [...competitor.cardNumbers] })));
        progress.report("SAVING", Math.min(offset + INSERT_BATCH, competitors.length));
      }
      await progress.settle();
      // Auditposten har bara antal, aldrig namn eller brickor.
      await tx.insert(schema.auditEvents).values({ raceId: input.raceId, entityType: "runner_database", entityId: database.id,
        action: "RUNNER_DATABASE_REFRESHED", actorKind: "USER_ACCOUNT", actorId: input.accountId, createdAt: now,
        after: { competitorCount: competitors.length, cardCount, clubCount: organisations.length, wholeCountry: input.wholeCountry,
          extraOrganisationCount: input.extra.length } });
      const done = new Date();
      await tx.update(jobs).set({ status: "DONE", step: null, competitorCount: competitors.length, outcome: "REFRESHED", updatedAt: done,
        finishedAt: done }).where(mine(job));
    });
  } catch (error) {
    if (!(error instanceof SupersededJob)) throw error;
    console.warn("Löpardatabasen: ett nyare jobb har tagit över; det äldre sparades inte");
  }
}

/**
 * Startar uppdateringen av klubbens (och de tillagda klubbarnas, eller hela landets) löpare. Svarar STARTED med läget när
 * jobbet har startats, ALREADY_RUNNING när ett annat jobb för klubben kör, annars felet som hindrade starten. `job` är
 * jobbets löfte (för tester); det avvisas aldrig: fel blir FAILED i läget och skrivs i loggen.
 */
export async function refreshRunnerDatabaseAsAdmin(db: Database, input: Authentication & { request: unknown }, runtime: EventorRuntime,
  now = new Date()): Promise<Failure | { status: "ok"; response: RunnerDatabaseRefreshResponse; job?: Promise<void> }> {
  const parsed = runnerDatabaseRefreshRequestSchema.safeParse(input.request);
  if (!parsed.success) return { status: "invalid-request" };
  const auth = await requireRaceRole(db, { ...input, role: "ADMIN", requireCsrf: true }, now);
  if (auth.status !== "authenticated") return auth;
  const reply = async (outcome: RunnerDatabaseRefreshOutcome) => ({ status: "ok" as const,
    response: runnerDatabaseRefreshResponseSchema.parse({ formatVersion: 1, raceId: input.raceId, outcome,
      settings: await settings(db, input.raceId, now) }) });
  const organisation = await raceOrganisation(db, input.raceId);
  if (!organisation) return reply("NO_ORGANISATION");
  const extra = parsed.data.extraOrganisationIds.filter((id) => id !== organisation.id);
  const [link] = await db.select().from(schema.raceEventorLinks).where(eq(schema.raceEventorLinks.raceId, input.raceId));
  const client = clientForLink(link, input.raceId, runtime);
  if (client.outcome !== "OK") return reply(client.outcome);
  const job = await claim(db, organisation.id, parsed.data.wholeCountry, now);
  if (!job) return reply("ALREADY_RUNNING");
  // Svaret läses före jobbets första steg, så att det alltid visar jobbet som just startat.
  const started = await reply("STARTED");
  const running = runJob(db, client.client, job, { raceId: input.raceId, accountId: auth.principal.accountId, organisation, extra,
    wholeCountry: parsed.data.wholeCountry }).catch(async (error: unknown) => {
    console.error(`Löpardatabasen: uppdateringen misslyckades: ${error instanceof Error ? error.message : String(error)}`);
    await finish(db, job, "UNAVAILABLE").catch((failure: unknown) =>
      console.error(`Löpardatabasen: jobbets läge kunde inte sparas: ${failure instanceof Error ? failure.message : String(failure)}`));
  });
  return { ...started, job: running };
}
