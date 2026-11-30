import { db } from "../../../../lib/db";
import { printLinkSavedProfilesRoute } from "../../../../lib/print-link-route-handlers";

/** ADR-0231, tillägg: «Spara» och «Spara som…» (färgerna tas ur länken). */
export async function POST(request: Request) {
  return printLinkSavedProfilesRoute(db, request);
}
