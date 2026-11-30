import { db } from "../../../../lib/db";
import { printLinkProfileRoute } from "../../../../lib/print-link-route-handlers";

/** ADR-0231: tryckarens färger (bara CMYK och ljushet per färg och banans färg; servern bygger profilen). */
export async function PUT(request: Request) {
  return printLinkProfileRoute(db, request);
}
