import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { pictureSaveRequestSchema, type PictureOwnerKind, type PictureState } from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { eventPictureIsPublic, pictureHasListFormat, zonedDate } from "@o-tid/domain";
import { requireClubRole, type ClubFailure, type ClubProof } from "./club-access";
import { autoPictureShas } from "./map-project-auto-picture";
import { mapProjectRoleOf, requireMapProject } from "./map-project-access";
import { decodeUploadedImage } from "./news";
import { activeEventAdministrationGrant, requireRaceRole } from "./race-session";
import { UUID_PATTERN } from "./serialization";
import type { DbExecutor } from "./snapshot";
import { authenticateUserAccountSessionForProtectedRead } from "./user-account";

/**
 * Steg F5 (ADR-0230 tillägg 2026-11-29): en valfri bild på en klubb, ett arrangemang eller ett kartprojekt, i tabellen `picture`
 * (migration 0150). Samma gränser och kontroller som nyhetsbilderna (`decodeUploadedImage`), beskuren till 4:3.
 *
 * Vem byter bilden: klubbens administratörer och ägare, arrangemangets administratörer (`requireRaceRole` på ett av dess lopp,
 * inte gästkonton) och kartprojektets ägare. Vem ser den: alla – utom en arrangemangsbild som visar tävlingskartan, som bara
 * arrangörerna (en roll på arrangemanget eller banläggningen i ett av dess lopp) och superadmin ser tills alla lopp är
 * genomförda (`eventPictureIsPublic`). Översynen 2026-11-29 (B14): ett kartprojekts bild syns bara där projektet självt får visas –
 * för alla när projektet är publicerat i Kartbanken, annars bara för projektets medlemmar (och klubbens administratörer) och
 * superadmin, privat och aldrig i en delad cache.
 *
 * ADR-0230 tillägg 2026-11-30: ett kartprojekt utan egen bild får sin automatiska bild (`map-project-auto-picture.ts`) på samma
 * adress. Den egna går alltid före. Den automatiska är ett kartutsnitt: den delas med alla bara när projektet är publicerat i
 * Kartbanken med förhandsbild och utan nedladdningsspärr (projektets eller arkivkartans), annars som en privat egen bild.
 */
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type PictureTarget = { kind: "club"; clubId: string } | { kind: "event"; raceId: string } | { kind: "map-project"; projectId: string };
type Owner = { kind: PictureOwnerKind; id: string };
type PictureFailure = ClubFailure;

const pictures = schema.pictures;
const ownerColumn = (kind: PictureOwnerKind) => kind === "club" ? pictures.clubId : kind === "event" ? pictures.eventId : pictures.mapProjectId;
const ownerValues = (owner: Owner) => ({ clubId: owner.kind === "club" ? owner.id : null, eventId: owner.kind === "event" ? owner.id : null,
  mapProjectId: owner.kind === "map-project" ? owner.id : null });

/** Bildens adress. Versionen (början av SHA-256 och valet om tävlingskartan) gör att webbläsaren får spara den länge. */
export const picturePath = (kind: PictureOwnerKind, ownerId: string, sha256: string, showsFullMap = false) =>
  `/api/public/pictures/${kind}/${ownerId}?v=${sha256.slice(0, 16)}${showsFullMap ? "k" : ""}`;

/** Bildernas adresser för en lista (klubbarna i Mitt O-Tid, kartprojekten, arrangörens arrangemang). */
export async function pictureUrls(tx: DbExecutor, kind: PictureOwnerKind, ids: readonly string[]): Promise<Map<string, string>> {
  return new Map([...(await pictureEntries(tx, kind, ids))].map(([id, entry]) => [id, entry.url]));
}

/** Som `pictureUrls`, med om bilden är kartprojektets automatiska (kartprojektets avsnitt Bild och listorna). */
export async function pictureEntries(tx: DbExecutor, kind: PictureOwnerKind, ids: readonly string[])
  : Promise<Map<string, { url: string; automatic: boolean }>> {
  const valid = [...new Set(ids)].filter(id => UUID_PATTERN.test(id));
  if (valid.length === 0) return new Map();
  const column = ownerColumn(kind);
  const rows = await tx.select({ id: column, sha256: pictures.sha256, showsFullMap: pictures.showsFullMap }).from(pictures)
    .where(inArray(column, valid));
  const found = new Map<string, { url: string; automatic: boolean }>(rows.flatMap(row => row.id
    ? [[row.id, { url: picturePath(kind, row.id, row.sha256, row.showsFullMap), automatic: false }] as const] : []));
  if (kind !== "map-project") return found;
  for (const [id, sha256] of await autoPictureShas(tx, valid.filter(id => !found.has(id)))) {
    found.set(id, { url: picturePath(kind, id, sha256), automatic: true });
  }
  return found;
}

/** Bildens rad: den egna, annars kartprojektets automatiska (som har en ritad bild). */
async function pictureRow(tx: DbExecutor, kind: PictureOwnerKind, ownerId: string)
  : Promise<{ image: Buffer; mediaType: string; sha256: string; showsFullMap: boolean; automatic: boolean } | undefined> {
  const [row] = await tx.select({ image: pictures.image, mediaType: pictures.mediaType, sha256: pictures.sha256, showsFullMap: pictures.showsFullMap })
    .from(pictures).where(eq(ownerColumn(kind), ownerId));
  if (row) return { ...row, automatic: false };
  if (kind !== "map-project") return undefined;
  const auto = schema.mapProjectAutoPictures;
  const [made] = await tx.select({ image: auto.image, mediaType: auto.mediaType, sha256: auto.sha256 }).from(auto)
    .where(eq(auto.mapProjectId, ownerId));
  return made?.image && made.mediaType && made.sha256
    ? { image: made.image, mediaType: made.mediaType, sha256: made.sha256, showsFullMap: false, automatic: true } : undefined;
}

/** Arrangemangets lopp och dagens datum i dess tidszon: är alla genomförda? */
async function eventIsOver(tx: DbExecutor, eventId: string, now: Date): Promise<boolean> {
  const [event] = await tx.select({ timeZone: schema.events.timeZone }).from(schema.events).where(eq(schema.events.id, eventId));
  if (!event) return false;
  const races = await tx.select({ raceDate: schema.races.raceDate, final: schema.races.officialResultFinalizationId }).from(schema.races)
    .where(eq(schema.races.eventId, eventId)).limit(1000);
  return eventPictureIsPublic({ showsFullMap: true, today: zonedDate(now, event.timeZone),
    races: races.map(race => ({ raceDate: race.raceDate, resultsFinal: race.final !== null })) });
}

/** Arrangör: en roll på arrangemanget (också funktionär och klubbens ledare) eller banläggningen i ett av dess lopp. */
async function isEventArranger(tx: DbExecutor, accountId: string, eventId: string): Promise<boolean> {
  if (await activeEventAdministrationGrant(tx, { accountId, eventId, roles: ["OWNER", "ADMIN", "FUNCTIONARY"] }, "none")) return true;
  const [grant] = await tx.select({ id: schema.courseSettingGrants.id }).from(schema.courseSettingGrants)
    .innerJoin(schema.races, eq(schema.races.id, schema.courseSettingGrants.raceId))
    .where(and(eq(schema.courseSettingGrants.accountId, accountId), eq(schema.races.eventId, eventId))).limit(1);
  return grant !== undefined;
}

/** Prövar rätten att byta bilden (skrivning) eller läsa dess läge och ger ägaren (klubben, arrangemanget, kartprojektet). */
async function authorize(tx: Transaction, target: PictureTarget, proof: ClubProof, now: Date, write: boolean)
  : Promise<PictureFailure | { status: "ok"; accountId: string; owner: Owner }> {
  if (target.kind === "club") {
    const member = await requireClubRole(tx, { ...proof, clubId: target.clubId }, "ADMIN", now, write);
    return member.status === "ok" ? { status: "ok", accountId: member.accountId, owner: { kind: "club", id: member.clubId } } : member;
  }
  if (target.kind === "map-project") {
    const access = await requireMapProject(tx, { ...proof, projectId: target.projectId }, now, "manage", write);
    return access.status === "ok" ? { status: "ok", accountId: access.accountId, owner: { kind: "map-project", id: access.project.id } } : access;
  }
  if (!UUID_PATTERN.test(target.raceId)) return { status: "not-found" };
  const auth = await requireRaceRole(tx, { raceId: target.raceId, sessionToken: proof.sessionToken, csrfCookie: proof.csrfCookie ?? null,
    csrfHeader: proof.csrfHeader ?? null, role: "ADMIN", requireCsrf: write }, now, write ? "update" : "share");
  if (auth.status !== "authenticated") return auth;
  // Demoläget: gästens bild skulle synas utåt (som publiceringen, som också vägras gästen).
  if (write && auth.principal.guest) return { status: "forbidden" };
  return { status: "ok", accountId: auth.principal.accountId, owner: { kind: "event", id: auth.principal.eventId } };
}

async function state(tx: DbExecutor, owner: Owner, now: Date): Promise<PictureState> {
  const row = await pictureRow(tx, owner.kind, owner.id);
  const hidden = Boolean(row?.showsFullMap) && !await eventIsOver(tx, owner.id, now);
  return { formatVersion: 1, pictureUrl: row ? picturePath(owner.kind, owner.id, row.sha256, row.showsFullMap) : null,
    showsFullMap: row?.showsFullMap ?? false, hiddenUntilOver: hidden, ...(owner.kind === "map-project" ? { automatic: row?.automatic ?? false } : {}) };
}

/** Bildens läge för den som får byta den (arbetsytans Publicera, klubbens och kartprojektets sida). */
export async function readPictureState(db: Database, input: ClubProof & { target: PictureTarget }, now = new Date())
  : Promise<PictureFailure | { status: "ok"; state: PictureState }> {
  return db.transaction(async tx => {
    const access = await authorize(tx, input.target, input, now, false);
    if (access.status !== "ok") return access;
    return { status: "ok", state: await state(tx, access.owner, now) };
  });
}

/** Ny eller bytt bild (ersätter den förra). Valet om tävlingskartan gäller bara ett arrangemang. */
export async function savePicture(db: Database, input: ClubProof & { target: PictureTarget; request: unknown }, now = new Date())
  : Promise<PictureFailure | { status: "saved"; state: PictureState }> {
  return db.transaction(async tx => {
    const access = await authorize(tx, input.target, input, now, true);
    if (access.status !== "ok") return access;
    const parsed = pictureSaveRequestSchema.safeParse(input.request);
    if (!parsed.success) return { status: "invalid-request" };
    const image = decodeUploadedImage(parsed.data.image);
    if (!image || !pictureHasListFormat(image.width, image.height)) return { status: "invalid-request" };
    if (parsed.data.showsFullMap && access.owner.kind !== "event") return { status: "invalid-request" };
    const column = ownerColumn(access.owner.kind);
    const values = { image: image.bytes, mediaType: image.mediaType, width: image.width, height: image.height, sha256: image.sha256,
      showsFullMap: parsed.data.showsFullMap ?? false, updatedBy: access.accountId, updatedAt: now };
    const [existing] = await tx.select({ id: pictures.id }).from(pictures).where(eq(column, access.owner.id)).for("update");
    if (existing) await tx.update(pictures).set(values).where(eq(pictures.id, existing.id));
    else await tx.insert(pictures).values({ id: randomUUID(), ...ownerValues(access.owner), ...values });
    return { status: "saved", state: await state(tx, access.owner, now) };
  });
}

export async function removePicture(db: Database, input: ClubProof & { target: PictureTarget }, now = new Date())
  : Promise<PictureFailure | { status: "saved"; state: PictureState }> {
  return db.transaction(async tx => {
    const access = await authorize(tx, input.target, input, now, true);
    if (access.status !== "ok") return access;
    await tx.delete(pictures).where(eq(ownerColumn(access.owner.kind), access.owner.id));
    return { status: "saved", state: await state(tx, access.owner, now) };
  });
}

/**
 * Bilden för den som får se den. `shared`: får sparas i delade cacher. En arrangemangsbild som visar tävlingskartan bara för
 * arrangörerna och superadmin tills tävlingen är över, och ett kartprojekts bild som inte är publicerat i Kartbanken bara för dem
 * som ser projektet (i båda fallen aldrig i en delad cache, eftersom svaret beror på kontot).
 */
export async function readPicture(db: Database, kind: PictureOwnerKind, ownerId: string, sessionToken: string | null, now = new Date())
  : Promise<{ image: Buffer; mediaType: string; sha256: string; showsFullMap: boolean; shared: boolean } | undefined> {
  if (!UUID_PATTERN.test(ownerId)) return undefined;
  return db.transaction(async tx => {
    const row = await pictureRow(tx, kind, ownerId);
    if (!row) return undefined;
    const seen = await visibility(tx, kind, ownerId, row.showsFullMap, sessionToken, now, row.automatic);
    return seen ? { image: row.image, mediaType: row.mediaType, sha256: row.sha256, showsFullMap: row.showsFullMap, shared: seen === "shared" } : undefined;
  });
}

/**
 * Steg F6: bildens adress för den som får se den (samma regel som `readPicture`), annars null. De publika sidorna visar då ingen
 * bildruta i stället för en bild som inte går att hämta.
 */
export async function visiblePictureUrl(db: Database, kind: PictureOwnerKind, ownerId: string, sessionToken: string | null, now = new Date())
  : Promise<string | null> {
  if (!UUID_PATTERN.test(ownerId)) return null;
  return db.transaction(async tx => {
    const row = await pictureRow(tx, kind, ownerId);
    if (!row || !await visibility(tx, kind, ownerId, row.showsFullMap, sessionToken, now, row.automatic)) return null;
    return picturePath(kind, ownerId, row.sha256, row.showsFullMap);
  });
}

/**
 * Kartprojektet syns för alla: det är publicerat i Kartbanken. Den automatiska bilden (ett kartutsnitt) dessutom bara när
 * Kartbanken visar förhandsbild och varken projektet eller arkivkartan det utgår från är spärrad för nedladdning.
 */
async function mapProjectIsPublic(tx: DbExecutor, projectId: string, automatic: boolean): Promise<boolean> {
  const [listing] = await tx.select({ showPreview: schema.publicMapListings.showPreview, accessMode: schema.publicMapListings.accessMode })
    .from(schema.publicMapListings).where(eq(schema.publicMapListings.mapProjectId, projectId)).limit(1);
  if (!listing) return false;
  if (!automatic) return true;
  if (!listing.showPreview || listing.accessMode === "USE_IN_OTID_LOCKED") return false;
  const [project] = await tx.select({ policy: schema.mapProjects.sourceDownloadPolicy, archivePolicy: schema.clubMaps.sourceDownloadPolicy })
    .from(schema.mapProjects)
    .leftJoin(schema.clubMapVersions, eq(schema.clubMapVersions.id, schema.mapProjects.baseVersionId))
    .leftJoin(schema.clubMaps, eq(schema.clubMaps.id, schema.clubMapVersions.mapId))
    .where(eq(schema.mapProjects.id, projectId));
  return project !== undefined && project.policy !== "CUSTODIANS_ONLY" && project.archivePolicy !== "CUSTODIANS_ONLY";
}

/** Får kontot se kartprojektet (en roll i det, också via klubben)? Läser bara; tar inte emot inbjudningar och rör inte projektet. */
async function seesMapProject(tx: DbExecutor, accountId: string, projectId: string): Promise<boolean> {
  const [project] = await tx.select({ id: schema.mapProjects.id, clubId: schema.mapProjects.clubId }).from(schema.mapProjects)
    .where(eq(schema.mapProjects.id, projectId));
  return project !== undefined && await mapProjectRoleOf(tx, accountId, project) !== undefined;
}

/** Vem ser bilden: alla (`shared`), bara de med rätt till ägaren och superadmin (`private`) eller ingen (false). */
async function visibility(tx: Transaction, kind: PictureOwnerKind, ownerId: string, showsFullMap: boolean, sessionToken: string | null,
  now: Date, automatic = false): Promise<"shared" | "private" | false> {
  if (kind === "map-project" ? await mapProjectIsPublic(tx, ownerId, automatic)
    : kind !== "event" || !showsFullMap || await eventIsOver(tx, ownerId, now)) return "shared";
  if (!sessionToken) return false;
  const auth = await authenticateUserAccountSessionForProtectedRead(tx, { sessionToken }, now);
  if (auth.status !== "authenticated") return false;
  if (auth.principal.superadmin) return "private";
  const allowed = kind === "map-project" ? await seesMapProject(tx, auth.principal.accountId, ownerId)
    : await isEventArranger(tx, auth.principal.accountId, ownerId);
  return allowed ? "private" : false;
}
