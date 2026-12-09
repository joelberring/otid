import { db } from "../../../../../../../lib/db";
import { raceAdministratorRoute } from "../../../../../../../lib/race-administrator-route-handlers";

/** Ägaren 2026-12-09: avfärda okända avläsningar («Inte en löpare») och ångra. Bara administratören. */
export async function POST(request: Request, context: { params: Promise<{ raceId: string }> }) {
  const { raceId } = await context.params;
  return raceAdministratorRoute(db, request, raceId, { kind: "unknown-readout-dismissal" });
}
