import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate, schema } from "@o-tid/database";
import { createMapJobCanvas } from "../../../../scripts/map-job-canvas";
import { createOrganizerEvent } from "../../src/organizer-events";
import { queueMapProjectAutoPictures, REDRAW_AFTER_MS } from "../../src/map-project-auto-picture";
import { claimMapJob, runMapJob } from "../../src/map-project-jobs";
import { createMapProjectNew } from "../../src/map-project-new";
import { createMapProjectFromUpload, listMapProjects } from "../../src/map-projects";
import { readPicture, readPictureState, removePicture, savePicture } from "../../src/pictures";
import { upsertMapProjectCatalogListing } from "../../src/public-map-catalog";
import { purgeRows } from "../../src/purge";
import { registerTestAccount } from "./accounts";

/**
 * ADR-0230 tillägg 2026-11-30: kartprojektets automatiska bild mot PostgreSQL – kartlistan lägger bildjobben, utskriftsarbetarens
 * jobb ritar och sparar bilden, den egna bilden går före, och den automatiska följer projektets synlighet (med Kartbankens
 * förhandsbild och nedladdningsspärren som extra villkor för att dela den med alla).
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_autobild_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const NOW = new Date("2026-11-30T10:00:00Z");
const mapBytes = new Uint8Array(await readFile(new URL("../../../../fixtures/maps/kartfil.omap", import.meta.url)));

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
}, 60_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_autobild_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

/** Utskriftsarbetaren: tar bildjobben i kön tills den är tom. */
async function runQueue(now = NOW): Promise<string[]> {
  const kinds: string[] = [];
  for (let job = await claimMapJob(db, "test-worker", now); job; job = await claimMapJob(db, "test-worker", now)) {
    kinds.push(job.kind);
    expect(await runMapJob(db, job, { worker: "test-worker", createCanvas: createMapJobCanvas }, now)).toBe("DONE");
  }
  return kinds;
}

async function listed(proof: { sessionToken: string }, now = NOW) {
  const result = await listMapProjects(db, proof, now);
  if (result.status !== "ok") throw new Error(result.status);
  return result.list.projects;
}

/** Början av en PNG med givna mått (servern läser bara huvudet). */
function ownPicture() {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, 40);
  new DataView(bytes.buffer).setUint32(20, 30);
  return { formatVersion: 1, image: { mediaType: "image/png", base64: Buffer.from(bytes).toString("base64"), width: 40, height: 30 } };
}

describe("kartprojektets automatiska bild (ADR-0230 tillägg 2026-11-30)", () => {
  it("listan lägger jobbet, arbetaren ritar en WebP 640 × 480, och bilden följer projektets synlighet", async () => {
    const owner = await registerTestAccount(db, undefined, NOW);
    const stranger = await registerTestAccount(db, undefined, NOW);
    const created = await createMapProjectFromUpload(db, { ...owner.proof, metadata: { formatVersion: 1, requestId: randomUUID(), name: "Skogen",
      fileName: "Skogen.omap" }, file: mapBytes }, NOW);
    if (created.status !== "created") throw new Error(created.status);
    const projectId = created.projectId;

    expect((await listed(owner.proof)).find(project => project.projectId === projectId)?.pictureUrl).toBeNull();
    // Kartjobben (den som väntar på ett svar) går före bildjobben.
    await db.insert(schema.mapProjectJobs).values({ id: randomUUID(), projectId, raceId: null, accountId: owner.accountId, kind: "OVERVIEW",
      request: {}, status: "QUEUED", createdAt: new Date(NOW.getTime() + 1000) });
    expect(await runQueue()).toEqual(["OVERVIEW", "THUMBNAIL"]);
    const [stored] = await db.select().from(schema.mapProjectAutoPictures).where(eq(schema.mapProjectAutoPictures.mapProjectId, projectId));
    expect(stored).toMatchObject({ mediaType: "image/webp", width: 640, height: 480 });
    expect(stored!.image!.subarray(8, 12).toString("ascii")).toBe("WEBP");

    const project = (await listed(owner.proof)).find(item => item.projectId === projectId)!;
    expect(project.pictureAutomatic).toBe(true);
    expect(project.pictureUrl).toBe(`/api/public/pictures/map-project/${projectId}?v=${stored!.sha256!.slice(0, 16)}`);
    expect((await readPictureState(db, { ...owner.proof, target: { kind: "map-project", projectId } }, NOW)))
      .toMatchObject({ status: "ok", state: { automatic: true, pictureUrl: project.pictureUrl } });

    // Privat projekt: bara medlemmarna, aldrig i en delad cache.
    expect(await readPicture(db, "map-project", projectId, owner.proof.sessionToken, NOW)).toMatchObject({ shared: false, mediaType: "image/webp" });
    expect(await readPicture(db, "map-project", projectId, stranger.proof.sessionToken, NOW)).toBeUndefined();
    expect(await readPicture(db, "map-project", projectId, null, NOW)).toBeUndefined();

    // I Kartbanken utan förhandsbild: den automatiska bilden (ett kartutsnitt) delas ändå inte.
    expect((await upsertMapProjectCatalogListing(db, { ...owner.proof, projectId,
      request: { formatVersion: 1, title: "Skogen", accessMode: "INFO_ONLY", showPreview: false } }, NOW)).status).toBe("ok");
    expect(await readPicture(db, "map-project", projectId, null, NOW)).toBeUndefined();
    expect(await readPicture(db, "map-project", projectId, owner.proof.sessionToken, NOW)).toMatchObject({ shared: false });
    // Med förhandsbild: för alla.
    await db.update(schema.publicMapListings).set({ showPreview: true }).where(eq(schema.publicMapListings.mapProjectId, projectId));
    expect(await readPicture(db, "map-project", projectId, null, NOW)).toMatchObject({ shared: true });
    // Spärrad för nedladdning: aldrig delad, bara medlemmarna.
    await db.update(schema.mapProjects).set({ sourceDownloadPolicy: "CUSTODIANS_ONLY" }).where(eq(schema.mapProjects.id, projectId));
    expect(await readPicture(db, "map-project", projectId, null, NOW)).toBeUndefined();
    expect(await readPicture(db, "map-project", projectId, stranger.proof.sessionToken, NOW)).toBeUndefined();
    expect(await readPicture(db, "map-project", projectId, owner.proof.sessionToken, NOW)).toMatchObject({ shared: false });

    // Den egna bilden går före; tas den bort visas den automatiska igen.
    const target = { kind: "map-project" as const, projectId };
    expect(await savePicture(db, { ...owner.proof, target, request: ownPicture() }, NOW)).toMatchObject({ status: "saved", state: { automatic: false } });
    expect(await readPicture(db, "map-project", projectId, owner.proof.sessionToken, NOW)).toMatchObject({ mediaType: "image/png" });
    // Den egna (publicerat projekt) syns för alla som förut, också när kartan är spärrad.
    expect(await readPicture(db, "map-project", projectId, null, NOW)).toMatchObject({ shared: true, mediaType: "image/png" });
    expect((await listed(owner.proof)).find(item => item.projectId === projectId)).not.toHaveProperty("pictureAutomatic");
    expect(await removePicture(db, { ...owner.proof, target }, NOW)).toMatchObject({ status: "saved", state: { automatic: true, pictureUrl: project.pictureUrl } });

    // Bilden följer med när projektet tas bort.
    await db.transaction(tx => purgeRows(tx, "map_project", [projectId]));
    expect(await db.select().from(schema.mapProjectAutoPictures).where(eq(schema.mapProjectAutoPictures.mapProjectId, projectId))).toEqual([]);
  });

  it("ritas om först när kartan ändrats och den förra bilden är minst tio minuter gammal; tom karta ger ingen bild", async () => {
    const owner = await registerTestAccount(db, undefined, NOW);
    const created = await createMapProjectFromUpload(db, { ...owner.proof, metadata: { formatVersion: 1, requestId: randomUUID(), name: "Ändras",
      fileName: "Andras.omap" }, file: mapBytes }, NOW);
    if (created.status !== "created") throw new Error(created.status);
    const empty = await createMapProjectNew(db, { ...owner.proof, request: { formatVersion: 1, requestId: randomUUID(), name: "Tom",
      symbolSet: "ISOM2017-2", scale: 10000, area: { crs: "SWEREF99TM", rings: [[[671000, 6573000], [672000, 6573000], [672000, 6574000], [671000, 6574000]]] } } }, NOW);
    if (empty.status !== "created") throw new Error(empty.status);
    await listed(owner.proof);
    expect(await runQueue()).toEqual(["THUMBNAIL", "THUMBNAIL"]);
    const projects = await listed(owner.proof);
    expect(projects.find(item => item.projectId === empty.projectId)?.pictureUrl).toBeNull();
    expect(projects.find(item => item.projectId === created.projectId)?.pictureAutomatic).toBe(true);
    // Inget nytt jobb: bilderna är aktuella (den tomma kartan har en rad utan bild).
    expect(await queueMapProjectAutoPictures(db, owner.accountId, [created.projectId, empty.projectId], NOW)).toBe(0);

    // Kartan ändras: inget nytt jobb förrän tio minuter gått.
    await db.update(schema.mapProjects).set({ seq: 5 }).where(eq(schema.mapProjects.id, created.projectId));
    expect(await queueMapProjectAutoPictures(db, owner.accountId, [created.projectId], new Date(NOW.getTime() + 60_000))).toBe(0);
    const later = new Date(NOW.getTime() + REDRAW_AFTER_MS + 60_000);
    expect(await queueMapProjectAutoPictures(db, owner.accountId, [created.projectId], later)).toBe(1);
    expect(await queueMapProjectAutoPictures(db, owner.accountId, [created.projectId], later)).toBe(0);
    expect(await runQueue(later)).toEqual(["THUMBNAIL"]);
    const [stored] = await db.select({ stamp: schema.mapProjectAutoPictures.stamp }).from(schema.mapProjectAutoPictures)
      .where(eq(schema.mapProjectAutoPictures.mapProjectId, created.projectId));
    expect(stored?.stamp).toMatch(/:5$/);
  });

  it("på ett tävlingsdygn: bara saknade bilder, högst två i kön, och inga omritningar", async () => {
    const owner = await registerTestAccount(db, undefined, NOW);
    const ids: string[] = [];
    for (const name of ["Tävlingsdag 1", "Tävlingsdag 2", "Tävlingsdag 3"]) {
      const created = await createMapProjectFromUpload(db, { ...owner.proof, metadata: { formatVersion: 1, requestId: randomUUID(), name,
        fileName: `${name}.omap` }, file: mapBytes }, NOW);
      if (created.status !== "created") throw new Error(created.status);
      ids.push(created.projectId);
    }
    const raceDay = new Date("2026-12-12T10:00:00Z");
    const event = await createOrganizerEvent(db, { ...owner.proof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
      readBody: async () => ({ formatVersion: 1, eventName: "Natt-KM", raceName: "", raceDate: "2026-12-12", timeZone: "Europe/Stockholm",
        raceType: "STANDARD" }) }, NOW);
    expect(event.status).toBe("created");
    expect(await queueMapProjectAutoPictures(db, owner.accountId, ids, raceDay)).toBe(2);
    expect(await queueMapProjectAutoPictures(db, owner.accountId, ids, raceDay)).toBe(0);
    expect(await runQueue(raceDay)).toEqual(["THUMBNAIL", "THUMBNAIL"]);
    expect(await queueMapProjectAutoPictures(db, owner.accountId, ids, raceDay)).toBe(1);
    expect(await runQueue(raceDay)).toEqual(["THUMBNAIL"]);
    // Kartan ändras på tävlingsdagen: ritas om först dagen efter.
    await db.update(schema.mapProjects).set({ seq: 3 }).where(eq(schema.mapProjects.id, ids[0]!));
    expect(await queueMapProjectAutoPictures(db, owner.accountId, ids, new Date(raceDay.getTime() + 3600_000))).toBe(0);
    expect(await queueMapProjectAutoPictures(db, owner.accountId, ids, new Date("2026-12-13T12:00:00Z"))).toBe(1);
  });
});
