import { db } from "../../../../../../lib/db";
import { pictureRoute } from "../../../../../../lib/picture-route-handlers";

/** Steg F5: arrangemangets bild (loppets arrangemang). Läget (GET), byt (PUT) och ta bort (DELETE); arrangemangets administratörer. */
type Context = { params: Promise<{ raceId: string }> };
const target = async (context: Context) => ({ kind: "event" as const, raceId: (await context.params).raceId });

export async function GET(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
export async function PUT(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
export async function DELETE(request: Request, context: Context): Promise<Response> { return pictureRoute(db, request, await target(context)); }
