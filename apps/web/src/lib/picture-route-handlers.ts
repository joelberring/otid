import { readPicture, readPictureState, removePicture, requireRaceRole, savePicture, type PictureTarget } from "@o-tid/application";
import { PICTURE_OWNER_KINDS, PICTURE_REQUEST_MAX_BYTES, pictureStateSchema, type PictureOwnerKind } from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import { failure, guarded, mutation, readProof, type ClubEnvironment } from "./club-route-handlers";
import { hasNoRequestBody, privateJson, readJsonBody } from "./security-policy";

/**
 * Steg F5 (ADR-0230 tillägg 2026-11-29): klubbens, arrangemangets och kartprojektets bild. Samma skydd som nyheternas anrop
 * (exakt Origin och CSRF på skrivningar, privata svar, högst `PICTURE_REQUEST_MAX_BYTES`); behörigheten avgörs i tjänsten.
 * GET ger bildens läge, PUT byter bilden, DELETE tar bort den.
 */
export async function pictureRoute(db: Database, request: Request, target: PictureTarget, environment: ClubEnvironment = process.env)
  : Promise<Response> {
  if (request.method === "GET") {
    const input = await readProof(request, environment);
    if ("response" in input) return input.response;
    return guarded(async () => {
      const denied = await eventAdmin(db, target, input.proof, false);
      if (denied) return denied;
      const result = await readPictureState(db, { ...input.proof, target });
      return result.status === "ok" ? privateJson(pictureStateSchema.parse(result.state)) : failure(result.status);
    });
  }
  // Origin och session först; arrangemangets roll före kroppen (utloggad och fel roll får 401/403, inte 400).
  const input = await mutation(request, environment, "stream");
  if ("response" in input) return input.response;
  return guarded(async () => {
    const denied = await eventAdmin(db, target, input.proof, true);
    if (denied) return denied;
    // En ogiltig kropp prövas i tjänsten efter behörigheten (som en ogiltig bild): `undefined` ger invalid-request där.
    let body: unknown;
    const remove = request.method === "DELETE" && await hasNoRequestBody(request);
    if (request.method !== "DELETE") body = await readJsonBody(request, PICTURE_REQUEST_MAX_BYTES).catch(() => undefined);
    const result = remove ? await removePicture(db, { ...input.proof, target }) : await savePicture(db, { ...input.proof, target, request: body });
    return result.status === "saved" ? privateJson(pictureStateSchema.parse(result.state)) : failure(result.status);
  });
}

/**
 * Arrangemangets bild: tävlingens rollkontroll först, som arbetsytans andra anrop (ADR-0172; `race-roles.test.ts` prövar den).
 * Tjänsten prövar den igen i sin transaktion.
 */
async function eventAdmin(db: Database, target: PictureTarget, proof: { sessionToken: string | null; csrfCookie?: string | null;
  csrfHeader?: string | null }, write: boolean): Promise<Response | undefined> {
  if (target.kind !== "event") return undefined;
  const auth = await requireRaceRole(db, { raceId: target.raceId, sessionToken: proof.sessionToken, csrfCookie: proof.csrfCookie ?? null,
    csrfHeader: proof.csrfHeader ?? null, role: "ADMIN", requireCsrf: write });
  return auth.status === "authenticated" ? undefined : failure(auth.status);
}

/**
 * Bilden. En öppen bild får sparas i delade cacher, med rätt version (`?v=`) länge; en arrangemangsbild som visar tävlingskartan
 * före tävlingen bara för arrangörerna, privat och aldrig i en delad cache. Okänd sort eller saknad bild: 404.
 */
export async function pictureImageRoute(db: Database, request: Request, kind: string, ownerId: string, sessionToken: string | null): Promise<Response> {
  if (!(PICTURE_OWNER_KINDS as readonly string[]).includes(kind)) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  return guarded(async () => {
    const image = await readPicture(db, kind as PictureOwnerKind, ownerId, sessionToken);
    if (!image) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    const versioned = new URL(request.url).searchParams.get("v") === `${image.sha256.slice(0, 16)}${image.showsFullMap ? "k" : ""}`;
    return new Response(new Uint8Array(image.image), { headers: {
      "content-type": image.mediaType, "content-length": String(image.image.byteLength), "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'", etag: `"${image.sha256}"`,
      "cache-control": image.shared ? (versioned ? "public, max-age=31536000, immutable" : "public, max-age=60") : "private, no-store",
      ...(image.shared ? {} : { vary: "Cookie" })
    } });
  });
}
