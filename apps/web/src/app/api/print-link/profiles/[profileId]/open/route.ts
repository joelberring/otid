import { db } from "../../../../../../lib/db";
import { printLinkOpenProfileRoute } from "../../../../../../lib/print-link-route-handlers";

/** ADR-0231, tillägg: «Öppna profil…» lägger en sparad profil på den här kartans färger. */
export async function POST(request: Request, context: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await context.params;
  return printLinkOpenProfileRoute(db, request, profileId);
}
