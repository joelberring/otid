import { db } from "../../../../../../../../../../lib/db";
import { raceAdministratorRoute } from "../../../../../../../../../../lib/race-administrator-route-handlers";

/** ADR-0231, tillägg: arrangören tar bort en av tryckarens sparade profiler. */
export async function DELETE(request: Request, context: { params: Promise<{ raceId: string; profileId: string }> }) {
  const { raceId, profileId } = await context.params;
  return raceAdministratorRoute(db, request, raceId, { kind: "course-setting-print-link-profile", profileId });
}
