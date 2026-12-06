import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { MAP_PROJECT_NEW_MAX_SIDE_M, mapProjectNewRequestSchema } from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import {
  MAP_READER_VERSION, declinationAt, newMapFile, newOcdFile, projectedToMapPoint, projectedToWgs84, readMapFile, wgs84ToProjected, type ProjectedPoint
} from "@o-tid/map-file";
import { areaPolygonProblem } from "@o-tid/map-revision";
import type { ClubFailure, ClubProof } from "./club-access";
import { addMapProjectMember } from "./map-project-access";
import { storeMapContent, mapStorageQuota } from "./map-content";
import { authenticateUserAccountSessionForMutation } from "./user-account";
import { assertHeavyWrite } from "./heavy-writes";

const SWEREF99TM = { kind: "EPSG", code: 3006 } as const;

export type MapProjectNewFailure = ClubFailure | { status: "quota" } | { status: "area-too-large" };

/**
 * ADR-0219 (K1, nya kartor): ett eget projekt med en ny tom karta (alla inloggade, ingen klubb). Området räknas om till
 * SWEREF 99 TM; kartans referenspunkt är mitten av områdets omslutande rektangel (avrundad till meter) och området sparas i
 * kartans mm. Kartfilen (`newMapFile`, O-Tids symbolset) är grundfilen som vilken uppladdad fil som helst.
 */
export async function createMapProjectNew(db: Database, input: ClubProof & { request: unknown }, now = new Date())
  : Promise<MapProjectNewFailure | { status: "created"; replayed: boolean; projectId: string }> {
  return db.transaction(async tx => {
    const auth = await authenticateUserAccountSessionForMutation(tx, { ...input, requireCsrf: true }, now);
    if (auth.status !== "authenticated") return auth;
    return newProject(tx, auth.principal.accountId, input.request, now);
  });
}

/**
 * Samma för ett konto som redan är känt (AI-kopplingen, ägaren 2026-11-12: «få en annan tråd att skapa en ny karta via mcp»).
 * Projektet får förvalet för AI-läget (förslag); självständigt arbete slår ägaren på själv.
 */
export async function createMapProjectNewForAccount(db: Database, input: { accountId: string; request: unknown }, now = new Date())
  : Promise<MapProjectNewFailure | { status: "created"; replayed: boolean; projectId: string }> {
  return db.transaction(tx => newProject(tx, input.accountId, input.request, now));
}

async function newProject(tx: Parameters<Parameters<Database["transaction"]>[0]>[0], accountId: string, raw: unknown, now: Date): Promise<MapProjectNewFailure | { status: "created"; replayed: boolean; projectId: string }> {
  const parsed = mapProjectNewRequestSchema.safeParse(raw);
  {
    if (!parsed.success) return { status: "invalid-request" } as const;
    const request = parsed.data;
    const [prior] = await tx.select().from(schema.mapProjects).where(eq(schema.mapProjects.requestId, request.requestId));
    if (prior) {
      return prior.createdBy === accountId && prior.baseSource === "NEW" ? { status: "created", replayed: true, projectId: prior.id } as const
        : { status: "conflict" } as const;
    }
    // ADR-0232: en ny karta är tung (grundkartan läggs in efteråt); nödbromsen och kontots kvot prövas.
    await assertHeavyWrite(tx, { accountId, now });
    const projected = request.area.rings.map(ring => ring.map(([x, y]): ProjectedPoint => request.area.crs === "WGS84"
      ? wgs84ToProjected(SWEREF99TM, y, x) : { easting: x, northing: y }));
    const all = projected.flat();
    const minE = Math.min(...all.map(point => point.easting)), maxE = Math.max(...all.map(point => point.easting));
    const minN = Math.min(...all.map(point => point.northing)), maxN = Math.max(...all.map(point => point.northing));
    if (!(maxE - minE > 0 && maxN - minN > 0)) return { status: "invalid-request" } as const;
    if (maxE - minE > MAP_PROJECT_NEW_MAX_SIDE_M || maxN - minN > MAP_PROJECT_NEW_MAX_SIDE_M) return { status: "area-too-large" } as const;
    const refPoint = { easting: Math.round((minE + maxE) / 2), northing: Math.round((minN + maxN) / 2) };
    const format = request.format ?? "OMAP";
    const extension = format === "OCD" ? ".ocd" : ".omap";
    let bytes: Uint8Array;
    try {
      // ADR-0223: utan angiven missvisning dagens enligt World Magnetic Model i områdets mitt.
      const center = projectedToWgs84({ kind: "EPSG", code: 3006 }, refPoint.easting, refPoint.northing);
      const declination = request.declination ?? declinationAt(center.latitude, center.longitude, now);
      const mapOptions = {
        symbolSet: request.symbolSet, scale: request.scale, refPoint, declinationDegrees: declination,
        notes: `${request.name}. Ny karta från O-Tid.`
      };
      bytes = format === "OCD" ? newOcdFile(mapOptions) : newMapFile(mapOptions);
    } catch {
      // Utanför Sverige eller en skala normen inte har.
      return { status: "invalid-request" } as const;
    }
    const georef = readMapFile(bytes, `ny${extension}`).georeference!;
    const area = projected.map(ring => ring.map(point => {
      const at = projectedToMapPoint(georef, point);
      return { x: Math.round(at.x * 1000) / 1000, y: Math.round(at.y * 1000) / 1000 };
    }));
    if (areaPolygonProblem(area)) return { status: "invalid-request" } as const;
    const stored = await storeMapContent(tx, bytes, accountId, now, mapStorageQuota());
    if (stored.status === "quota") return stored;
    const projectId = randomUUID();
    await tx.insert(schema.mapProjects).values({ id: projectId, clubId: null, name: request.name, baseVersionId: null,
      baseFileName: `${fileStem(request.name)}${extension}`, baseSource: "NEW", baseSha256: stored.sha256, baseFormat: format,
      readerVersion: MAP_READER_VERSION, status: "OPEN", seq: 0, createdBy: accountId, createdAt: now, requestId: request.requestId, area });
    await addMapProjectMember(tx, { projectId, accountId, role: "OWNER", addedBy: accountId, now });
    return { status: "created", replayed: false, projectId } as const;
  }
}

/** Projektets namn som filnamn: tecken som inte får finnas i filnamn byts mot bindestreck. */
function fileStem(name: string): string {
  const printable = [...name].map(char => char.charCodeAt(0) < 32 ? "-" : char).join("");
  return printable.replace(/[\\/:*?"<>|]+/g, "-").trim().slice(0, 190) || "Karta";
}
