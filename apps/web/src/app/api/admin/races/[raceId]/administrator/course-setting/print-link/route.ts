import { db } from "../../../../../../../../lib/db";
import { raceAdministratorRoute } from "../../../../../../../../lib/race-administrator-route-handlers";

type Context = { params: Promise<{ raceId: string }> };

/** ADR-0231: tryckarens länk – läget (utan nyckel och kod). */
export async function GET(request: Request, context: Context) {
  const { raceId } = await context.params;
  return raceAdministratorRoute(db, request, raceId, { kind: "course-setting-print-link" });
}

/** «Skicka till tryck»: ny länk med ögonblicksbilden; den förra stängs av. Svaret har nyckeln och koden, den enda gången. */
export async function POST(request: Request, context: Context) {
  const { raceId } = await context.params;
  return raceAdministratorRoute(db, request, raceId, { kind: "course-setting-print-link" });
}

/** «Stäng av länken». */
export async function DELETE(request: Request, context: Context) {
  const { raceId } = await context.params;
  return raceAdministratorRoute(db, request, raceId, { kind: "course-setting-print-link" });
}
