import { db } from "../../../../../../../../../lib/db";
import { raceAdministratorRoute } from "../../../../../../../../../lib/race-administrator-route-handlers";

/** Ägaren 2026-12-09: klassbytets förhandsvisning (starttid, variant och resultat). Ändrar inget. */
export async function POST(request: Request, context: { params: Promise<{ raceId: string; entryId: string }> }) {
  const { raceId, entryId } = await context.params;
  return raceAdministratorRoute(db, request, raceId, { kind: "transfer-preview", entryId });
}
