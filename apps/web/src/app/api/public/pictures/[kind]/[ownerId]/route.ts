import { db } from "../../../../../../lib/db";
import { pictureImageRoute } from "../../../../../../lib/picture-route-handlers";
import { accountSessionToken } from "../../../../../../lib/public-race-gate";

/** Steg F5: klubbens, arrangemangets eller kartprojektets bild (`kind` = club, event eller map-project). */
export async function GET(request: Request, context: { params: Promise<{ kind: string; ownerId: string }> }): Promise<Response> {
  const { kind, ownerId } = await context.params;
  return pictureImageRoute(db, request, kind, ownerId, await accountSessionToken());
}
