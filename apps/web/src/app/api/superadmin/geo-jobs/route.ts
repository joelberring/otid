import { db } from "../../../../lib/db";
import { superadminGeoJobsRoute } from "../../../../lib/superadmin-route-handlers";

/** Ägaren 2026-12-01: superadmin ser laserkörningarna. */
export async function GET(request: Request): Promise<Response> {
  return superadminGeoJobsRoute(db, request);
}
