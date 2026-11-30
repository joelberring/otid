import { db } from "../../../../lib/db";
import { printLinkMapRoute } from "../../../../lib/print-link-route-handlers";

/** ADR-0231: kartfilen för tryckarens förhandsvisning (inte om den är nedladdningsspärrad). */
export async function GET(request: Request) {
  return printLinkMapRoute(db, request);
}
