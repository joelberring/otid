import { db } from "../../../../../../lib/db";
import { pictureRoute } from "../../../../../../lib/picture-route-handlers";

/** Steg F5: kartprojektets bild. Läget (GET), byt (PUT) och ta bort (DELETE); projektets ägare. */
type Context = { params: Promise<{ projectId: string }> };
const target = async (context: Context) => ({ kind: "map-project" as const, projectId: (await context.params).projectId });

export async function GET(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
export async function PUT(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
export async function DELETE(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
