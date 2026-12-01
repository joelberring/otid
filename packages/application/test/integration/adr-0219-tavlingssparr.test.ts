import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate, schema } from "@o-tid/database";
import { createMapProjectFromUpload } from "../../src/map-projects";
import { lantmaterietRuntimeFromEnvironment } from "../../src/map-project-lantmateriet";
import { laserRuntimeFromEnvironment } from "../../src/map-project-laser";
import { claimGeoJob, createGeoJob, listGeoJobs } from "../../src/map-project-geo-jobs";
import { geoServerSettings, manageGeoServer, type Hetzner } from "../../src/geo-server";
import { geoRaceBlock, geoRaceBlockSettings } from "../../src/geo-race-block";
import { saveMapSourceCredential } from "../../src/map-source-credentials";
import { registerTestAccount } from "./accounts";

/**
 * ADR-0219 tillägg 2026-12-01 (tävlingsspärren): ett laserjobb som läggs under en tävling (minst 20 deltagare, 60 min före
 * första start till 150 min efter sista start) tas emot och köas, men lämnas inte ut och startar ingen geo-server. Efter
 * fönstret tas det som vanligt. En liten träning spärrar inte, och `OTID_GEO_RACE_BLOCK=off` stänger av spärren.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_adr0219r_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
// Nattävlingen: första start 18:00 i Stockholm (17:00 UTC), sista lottade start 18:38 (17:38 UTC). Fönstret 16:00–20:08 UTC.
const BEFORE = new Date("2026-12-09T15:30:00Z");
const INSIDE = new Date("2026-12-09T17:10:00Z");
const AFTER = new Date("2026-12-09T20:08:00Z");
const mapBytes = new Uint8Array(await readFile(new URL("../../../../fixtures/maps/kartfil.omap", import.meta.url)));
const environment = { OTID_EVENTOR_MASTER_KEY: randomBytes(32).toString("base64"), OTID_HETZNER_TOKEN: "hetzner-nyckel",
  O_TID_PUBLIC_ORIGIN: "https://otid.example.se", OTID_GEO_SERVER_TYPES: "cx23", OTID_GEO_SERVER_LOCATIONS: "fsn1" };
const runtime = laserRuntimeFromEnvironment(lantmaterietRuntimeFromEnvironment(environment));
const LAZ = "https://dl1.lantmateriet.se/hojd/laser/skog/ruta.laz";

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
}, 60_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_adr0219r_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

/** En tävling med `runners` deltagare (en struken till), lottade var 2:a minut från 18:00 svensk tid. */
async function race(runners: number) {
  const eventId = randomUUID(), raceId = randomUUID(), courseId = randomUUID(), courseVersionId = randomUUID(), classId = randomUUID();
  await db.transaction(async tx => {
    await tx.insert(schema.events).values({ id: eventId, name: "Natt-KM", startsOn: "2026-12-09", timeZone: "Europe/Stockholm" });
    await tx.insert(schema.races).values({ id: raceId, eventId, name: "Natt-KM", raceDate: "2026-12-09", firstStartTime: "18:00" });
    await tx.insert(schema.courses).values({ id: courseId, raceId, name: "Lång" });
    await tx.insert(schema.courseVersions).values({ id: courseVersionId, courseId, version: 1 });
    await tx.insert(schema.classes).values({ id: classId, raceId, courseVersionId, name: "H21" });
    await tx.insert(schema.entries).values(Array.from({ length: runners + 1 }, (_, index) => ({ raceId, classId, givenName: "Löpare", familyName: String(index),
      fixedStartTime: new Date(Date.parse("2026-12-09T17:00:00Z") + index * 120_000),
      // Den sista är struken (start 20:00 svensk tid skulle annars förlänga fönstret) och räknas inte.
      ...(index === runners ? { struckAt: BEFORE, fixedStartTime: new Date("2026-12-09T19:00:00Z") } : {}) })));
  });
  return raceId;
}

const hetzner = () => {
  const created: string[] = [];
  const fake: Hetzner = {
    create: async input => { created.push(input.name); return { ok: true, id: created.length }; },
    remove: async () => true, list: async () => [], types: async () => []
  };
  return { fake, created };
};

describe("ADR-0219 tillägg 2026-12-01: tävlingsspärren för laserkörningarna", () => {
  it("inställningarna ur miljön", () => {
    expect(geoRaceBlockSettings({})).toEqual({ beforeMinutes: 60, afterMinutes: 150, minEntries: 20 });
    expect(geoRaceBlockSettings({ OTID_GEO_RACE_BLOCK_BEFORE_MIN: "30", OTID_GEO_RACE_BLOCK_AFTER_MIN: "", OTID_GEO_RACE_BLOCK_MIN_ENTRIES: "x" }))
      .toEqual({ beforeMinutes: 30, afterMinutes: 150, minEntries: 20 });
    expect(geoRaceBlockSettings({ OTID_GEO_RACE_BLOCK: "off" })).toBeUndefined();
  });

  it("en liten träning spärrar inte", async () => {
    await race(19);
    expect(await geoRaceBlock(db, INSIDE, environment)).toBeUndefined();
  });

  it("ett jobb lagt under tävlingen köas, lämnas inte ut och startar ingen server; efter fönstret tas det", async () => {
    await race(20);
    expect(await geoRaceBlock(db, BEFORE, environment)).toBeUndefined();
    expect(await geoRaceBlock(db, INSIDE, environment)).toEqual({ until: "2026-12-09T20:08:00.000Z", clock: "21:08" });
    expect(await geoRaceBlock(db, INSIDE, { ...environment, OTID_GEO_RACE_BLOCK: "off" })).toBeUndefined();

    const owner = await registerTestAccount(db, undefined, INSIDE);
    const project = await createMapProjectFromUpload(db, { ...owner.proof, metadata: { formatVersion: 1, requestId: randomUUID(), name: "Geo",
      fileName: "Geo.omap" }, file: mapBytes }, INSIDE);
    if (project.status !== "created") throw new Error(project.status);
    await saveMapSourceCredential(db, { ...owner.proof, request: { formatVersion: 1, method: "BASIC", id: "a", secret: "b" } }, environment, INSIDE);
    const job = await createGeoJob(db, { ...owner.proof, projectId: project.projectId, request: { formatVersion: 1, requestId: randomUUID(), kind: "PULLAUTIN",
      name: "Natt", tiles: [{ id: "r", href: LAZ, bbox: null, epsg: 3006 }], settings: {} } }, runtime, INSIDE);
    expect(job).toMatchObject({ status: "created", job: { status: "QUEUED" } });

    const listed = await listGeoJobs(db, { ...owner.proof, projectId: project.projectId }, { state: "OFF", detail: null }, INSIDE, environment);
    expect(listed).toMatchObject({ status: "ok", list: { raceBlock: { clock: "21:08" } } });

    expect(await claimGeoJob(db, "geo-1", INSIDE, environment)).toBeUndefined();
    const { fake, created } = hetzner();
    expect(await manageGeoServer(db, fake, geoServerSettings(environment)!, async () => undefined, INSIDE)).toEqual({ action: "none", detail: null });
    expect(created).toEqual([]);
    const [queued] = await db.select({ status: schema.mapProjectGeoJobs.status }).from(schema.mapProjectGeoJobs);
    expect(queued?.status).toBe("QUEUED");

    // Efter fönstret: geo-servern startas och jobbet lämnas ut.
    const later = await listGeoJobs(db, { ...owner.proof, projectId: project.projectId }, { state: "OFF", detail: null }, AFTER, environment);
    expect(later).toMatchObject({ status: "ok" });
    expect(later.status === "ok" ? later.list.raceBlock : "fel").toBeUndefined();
    expect(await manageGeoServer(db, fake, geoServerSettings(environment)!, async () => undefined, AFTER)).toMatchObject({ action: "created" });
    expect(await claimGeoJob(db, "geo-1", AFTER, environment)).toMatchObject({ jobId: job.status === "created" ? job.job.jobId : "" });
  });
});
