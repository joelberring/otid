import { db } from "../../../../../../lib/db";
import { printLinkPdfRoute } from "../../../../../../lib/print-link-route-handlers";

/** ADR-0231: tryckarens PDF (bara länkens egna jobb). */
export async function GET(request: Request, context: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await context.params;
  return printLinkPdfRoute(db, request, jobId);
}
