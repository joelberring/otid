import { db } from "../../../../lib/db";
import { printLinkJobsRoute } from "../../../../lib/print-link-route-handlers";

/** ADR-0231: tryckarens PDF:er. */
export async function GET(request: Request) {
  return printLinkJobsRoute(db, request);
}

/** ADR-0231: «Skapa PDF» för en utskrift i länken (arrangörens förfrågan med tryckarens färger). */
export async function POST(request: Request) {
  return printLinkJobsRoute(db, request);
}
