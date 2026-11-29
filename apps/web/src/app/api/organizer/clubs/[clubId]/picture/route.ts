import { db } from "../../../../../../lib/db";
import { pictureRoute } from "../../../../../../lib/picture-route-handlers";

/** Steg F5: klubbens bild. Läget (GET), byt (PUT) och ta bort (DELETE); administratörer och ägare. */
type Context = { params: Promise<{ clubId: string }> };
const target = async (context: Context) => ({ kind: "club" as const, clubId: (await context.params).clubId });

export async function GET(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
export async function PUT(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
export async function DELETE(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
