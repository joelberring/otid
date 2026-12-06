import { db } from "../../../../../../lib/db";
import { mapProjectHeavyWriteRoute } from "../../../../../../lib/map-project-route-handlers";

type Context = { params: Promise<{ projectId: string }> };

/** ADR-0232: får en stor inläggning (grundkartan, en import) göras just nu? 200, eller 507 med beskedet. */
export async function GET(request: Request, context: Context): Promise<Response> {
  const { projectId } = await context.params;
  return mapProjectHeavyWriteRoute(db, request, projectId);
}
