import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate, schema } from "@o-tid/database";
import { acceptAllInvitations } from "../../src/account-arrival";
import { createClub, listMyClubs } from "../../src/clubs";
import { createMapProjectFromUpload, inviteMapProjectMember } from "../../src/map-projects";
import { createOrganizerEvent, listMyEvents } from "../../src/organizer-events";
import { readPicture, readPictureState, removePicture, savePicture, visiblePictureUrl } from "../../src/pictures";
import { upsertMapProjectCatalogListing } from "../../src/public-map-catalog";
import { purgeRows } from "../../src/purge";
import { setSuperadmin } from "../../src/superadmin";
import { raceAuth, registerTestAccount } from "./accounts";

/**
 * Steg F5 (ADR-0230 tillägg 2026-11-29): klubbens och arrangemangets bild mot PostgreSQL – vem som får byta den, samma kontroller
 * som nyhetsbilderna, och regeln att en bild som visar tävlingskartan bara syns för arrangörerna tills tävlingen är över.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_stegf5_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const NOW = new Date("2026-11-29T10:00:00Z");
const RACE_DAY_EVENING = new Date("2026-12-09T20:00:00Z");
const DAY_AFTER = new Date("2026-12-10T08:00:00Z");
const mapBytes = new Uint8Array(await readFile(new URL("../../../../fixtures/maps/kartfil.omap", import.meta.url)));

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
}, 60_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_stegf5_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

/** Början av en PNG med givna mått: servern läser bara huvudet (typ och mått), bilden avkodas aldrig. */
function png(width: number, height: number): string {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return Buffer.from(bytes).toString("base64");
}
const picture = (extra: Record<string, unknown> = {}, width = 40, height = 30) => ({ formatVersion: 1,
  image: { mediaType: "image/png", base64: png(width, height), width, height }, ...extra });

async function eventWithRace(raceDate: string) {
  const owner = await registerTestAccount(db, undefined, NOW);
  const created = await createOrganizerEvent(db, { ...owner.proof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: "Natt-KM", raceName: "", raceDate, timeZone: "Europe/Stockholm", raceType: "STANDARD" }) }, NOW);
  if (created.status !== "created") throw new Error("Arrangemanget kunde inte skapas");
  const [race] = await db.select({ eventId: schema.races.eventId }).from(schema.races).where(eq(schema.races.id, created.response.raceId));
  return { owner, raceId: created.response.raceId, eventId: race!.eventId };
}

describe("steg F5 bilder", () => {
  it("klubbens bild: administratören byter, medlemmen och främlingen får inte, alla ser den, den följer klubbens lista", async () => {
    const owner = await registerTestAccount(db, undefined, NOW);
    const created = await createClub(db, { ...owner.proof, request: { formatVersion: 1, requestId: randomUUID(), name: "OK Bild" } }, NOW);
    if (created.status !== "created") throw new Error("Ingen klubb");
    const clubId = created.club.clubId;
    const reader = await registerTestAccount(db, undefined, NOW);
    await db.insert(schema.clubMembers).values({ id: randomUUID(), clubId, accountId: reader.accountId, role: "READER", addedAt: NOW,
      addedBy: owner.accountId, requestId: randomUUID() });
    const stranger = await registerTestAccount(db, undefined, NOW);
    const target = { kind: "club" as const, clubId };

    expect(await savePicture(db, { ...reader.proof, target, request: picture() }, NOW)).toEqual({ status: "forbidden" });
    expect(await savePicture(db, { ...stranger.proof, target, request: picture() }, NOW)).toEqual({ status: "not-found" });
    expect(await savePicture(db, { sessionToken: null, target, request: picture() }, NOW)).toEqual({ status: "unauthorized" });
    // Samma kontroller som nyhetsbilderna, och formatet 4:3; tävlingskartan bara för arrangemang.
    for (const bad of [picture({}, 40, 40), { ...picture(), image: { ...picture().image, mediaType: "image/jpeg" } },
      { ...picture(), image: { ...picture().image, width: 44, height: 33 } }, picture({ showsFullMap: true }), { formatVersion: 1 }]) {
      expect(await savePicture(db, { ...owner.proof, target, request: bad }, NOW)).toEqual({ status: "invalid-request" });
    }
    const saved = await savePicture(db, { ...owner.proof, target, request: picture() }, NOW);
    expect(saved).toMatchObject({ status: "saved", state: { showsFullMap: false, hiddenUntilOver: false } });
    if (saved.status !== "saved") throw new Error("Ingen bild");
    expect(saved.state.pictureUrl).toMatch(new RegExp(`^/api/public/pictures/club/${clubId}\\?v=[0-9a-f]{16}$`));
    expect(await readPicture(db, "club", clubId, null, NOW)).toMatchObject({ mediaType: "image/png", shared: true });
    const mine = await listMyClubs(db, reader.proof, NOW);
    expect(mine.status === "ok" && mine.clubs[0]?.pictureUrl).toBe(saved.state.pictureUrl);

    // Byt bilden: en rad per klubb; ta bort.
    const changed = await savePicture(db, { ...owner.proof, target, request: picture({}, 80, 60) }, NOW);
    expect(changed.status === "saved" && changed.state.pictureUrl).not.toBe(saved.state.pictureUrl);
    expect((await db.select().from(schema.pictures).where(eq(schema.pictures.clubId, clubId))).length).toBe(1);
    expect(await removePicture(db, { ...reader.proof, target }, NOW)).toEqual({ status: "forbidden" });
    expect(await removePicture(db, { ...owner.proof, target }, NOW)).toMatchObject({ status: "saved", state: { pictureUrl: null } });
    expect(await readPicture(db, "club", clubId, null, NOW)).toBeUndefined();
  });

  it("en bild över tävlingskartan syns bara för arrangörerna tills tävlingen är över", async () => {
    const { owner, raceId, eventId } = await eventWithRace("2026-12-09");
    const functionary = await raceAuth(db, raceId, "FUNCTIONARY", NOW);
    const stranger = await registerTestAccount(db, undefined, NOW);
    const boss = await registerTestAccount(db, undefined, NOW);
    expect(await setSuperadmin(db, { email: boss.email, superadmin: true })).toMatchObject({ status: "changed" });
    const target = { kind: "event" as const, raceId };

    // Funktionären får inte byta bilden.
    expect(await savePicture(db, { ...functionary, target, request: picture() }, NOW)).toEqual({ status: "forbidden" });
    const plain = await savePicture(db, { ...owner.proof, target, request: picture() }, NOW);
    expect(plain).toMatchObject({ status: "saved", state: { showsFullMap: false, hiddenUntilOver: false } });
    expect(await readPicture(db, "event", eventId, null, NOW)).toMatchObject({ shared: true });

    const map = await savePicture(db, { ...owner.proof, target, request: picture({ showsFullMap: true }) }, NOW);
    expect(map).toMatchObject({ status: "saved", state: { showsFullMap: true, hiddenUntilOver: true } });
    if (map.status !== "saved") throw new Error("Ingen bild");
    expect(map.state.pictureUrl).toMatch(/\?v=[0-9a-f]{16}k$/);
    // Före och under tävlingsdagen: inte för utloggade, främlingar eller ogiltiga sessioner; arrangörerna och superadmin privat.
    for (const when of [NOW, RACE_DAY_EVENING]) {
      expect(await readPicture(db, "event", eventId, null, when)).toBeUndefined();
      expect(await readPicture(db, "event", eventId, stranger.proof.sessionToken, when)).toBeUndefined();
      expect(await readPicture(db, "event", eventId, "otid_user_session_v1.fel", when)).toBeUndefined();
      expect(await readPicture(db, "event", eventId, owner.proof.sessionToken, when)).toMatchObject({ shared: false });
      // Steg F6: tävlingssidan visar ingen bildruta för den som inte får se bilden.
      expect(await visiblePictureUrl(db, "event", eventId, null, when)).toBeNull();
      expect(await visiblePictureUrl(db, "event", eventId, owner.proof.sessionToken, when)).toMatch(/^\/api\/public\/pictures\/event\//);
      expect(await readPicture(db, "event", eventId, functionary.sessionToken, when)).toMatchObject({ shared: false });
      expect(await readPicture(db, "event", eventId, boss.proof.sessionToken, when)).toMatchObject({ shared: false });
    }
    // Arrangörens lista har bilden; läget säger att den är dold.
    const mine = await listMyEvents(db, owner.proof, NOW);
    expect(mine.status === "ok" && mine.response.events.find(event => event.eventId === eventId)?.pictureUrl).toBe(map.state.pictureUrl);
    expect(await readPictureState(db, { ...owner.proof, target }, NOW)).toMatchObject({ status: "ok", state: { hiddenUntilOver: true } });

    // Dagen efter är tävlingen över: bilden syns för alla och får sparas i delade cacher.
    expect(await readPicture(db, "event", eventId, null, DAY_AFTER)).toMatchObject({ shared: true, showsFullMap: true });
    expect(await visiblePictureUrl(db, "event", eventId, null, DAY_AFTER)).toMatch(/\?v=[0-9a-f]{16}k$/);
    expect(await readPictureState(db, { ...owner.proof, target }, DAY_AFTER)).toMatchObject({ status: "ok", state: { hiddenUntilOver: false } });

    // Bilden följer med när arrangemanget tas bort.
    await db.transaction(tx => purgeRows(tx, "event", [eventId]));
    expect(await db.select().from(schema.pictures).where(eq(schema.pictures.eventId, eventId))).toEqual([]);
  });

  it("med flera lopp döljs bilden tills det sista är genomfört; okända sorter och id ger inget", async () => {
    const { owner, raceId, eventId } = await eventWithRace("2026-12-01");
    await db.insert(schema.races).values({ eventId, name: "Dag 2", raceDate: "2026-12-12" });
    expect(await savePicture(db, { ...owner.proof, target: { kind: "event", raceId }, request: picture({ showsFullMap: true }) }, NOW))
      .toMatchObject({ status: "saved" });
    expect(await readPicture(db, "event", eventId, null, DAY_AFTER)).toBeUndefined();
    expect(await readPicture(db, "event", eventId, null, new Date("2026-12-13T08:00:00Z"))).toMatchObject({ shared: true });
    expect(await readPicture(db, "event", "inte-ett-id", null, NOW)).toBeUndefined();
    expect(await readPicture(db, "club", eventId, null, NOW)).toBeUndefined();
  });
  it("kartprojektets bild (översynen 2026-11-29, B14): bara medlemmarna och privat tills projektet är publicerat i Kartbanken", async () => {
    const owner = await registerTestAccount(db, undefined, NOW);
    const member = await registerTestAccount(db, undefined, NOW);
    const stranger = await registerTestAccount(db, undefined, NOW);
    const created = await createMapProjectFromUpload(db, { ...owner.proof, metadata: { formatVersion: 1, requestId: randomUUID(), name: "Skogen",
      fileName: "Skogen.omap" }, file: mapBytes }, NOW);
    if (created.status !== "created") throw new Error(created.status);
    const projectId = created.projectId;
    expect((await inviteMapProjectMember(db, { ...owner.proof, projectId, request: { formatVersion: 1, requestId: randomUUID(), email: member.email,
      role: "READ" } }, NOW, async () => undefined)).status).toBe("invited");
    await db.transaction(tx => acceptAllInvitations(tx, member.accountId, NOW));
    const target = { kind: "map-project" as const, projectId };
    expect(await savePicture(db, { ...member.proof, target, request: picture() }, NOW)).toEqual({ status: "forbidden" });
    expect((await savePicture(db, { ...owner.proof, target, request: picture() }, NOW)).status).toBe("saved");

    // Privat projekt: ägaren och medlemmen ser bilden, aldrig i en delad cache; främlingen och den utan konto ser ingen.
    expect(await readPicture(db, "map-project", projectId, owner.proof.sessionToken, NOW)).toMatchObject({ shared: false });
    expect(await readPicture(db, "map-project", projectId, member.proof.sessionToken, NOW)).toMatchObject({ shared: false });
    expect(await readPicture(db, "map-project", projectId, stranger.proof.sessionToken, NOW)).toBeUndefined();
    expect(await readPicture(db, "map-project", projectId, null, NOW)).toBeUndefined();
    expect(await visiblePictureUrl(db, "map-project", projectId, null, NOW)).toBeNull();
    const superadmin = await registerTestAccount(db, undefined, NOW);
    await setSuperadmin(db, { email: superadmin.email, superadmin: true });
    expect(await readPicture(db, "map-project", projectId, superadmin.proof.sessionToken, NOW)).toMatchObject({ shared: false });

    // Publicerat i Kartbanken: projektet syns för alla, och då bilden också (delad cache).
    const listed = await upsertMapProjectCatalogListing(db, { ...owner.proof, projectId,
      request: { formatVersion: 1, title: "Skogen", accessMode: "INFO_ONLY", showPreview: false } }, NOW);
    expect(listed.status).toBe("ok");
    expect(await readPicture(db, "map-project", projectId, null, NOW)).toMatchObject({ shared: true });
    expect(await readPicture(db, "map-project", projectId, stranger.proof.sessionToken, NOW)).toMatchObject({ shared: true });
  });
});
