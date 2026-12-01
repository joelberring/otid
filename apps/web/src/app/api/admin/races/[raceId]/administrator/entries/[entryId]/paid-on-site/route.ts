import { db } from "../../../../../../../../../lib/db";
import { raceAdministratorRoute } from "../../../../../../../../../lib/race-administrator-route-handlers";

/** ADR-0170 tillägg 2026-12-01: deltagarkortets "Betald på plats" (läsa och kryssa i eller ur). Bara administratören. */
export async function GET(request: Request, context: { params: Promise<{ raceId: string; entryId: string }> }) {
  const { raceId, entryId } = await context.params;
  return raceAdministratorRoute(db, request, raceId, { kind: "entry-paid-on-site", entryId });
}

export async function PUT(request: Request, context: { params: Promise<{ raceId: string; entryId: string }> }) {
  const { raceId, entryId } = await context.params;
  return raceAdministratorRoute(db, request, raceId, { kind: "entry-paid-on-site", entryId });
}
