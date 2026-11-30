import { db } from "../../../lib/db";
import { printLinkViewRoute } from "../../../lib/print-link-route-handlers";

/** ADR-0231: tryckarens sida (nyckeln och koden i huvudena, ingen session). */
export async function GET(request: Request) {
  return printLinkViewRoute(db, request);
}
