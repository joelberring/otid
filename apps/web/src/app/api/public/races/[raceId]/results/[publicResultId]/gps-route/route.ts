import { db } from "../../../../../../../../lib/db";
import { publicRaceResponse } from "../../../../../../../../lib/public-race-gate";
import { publicRouteUploadRoute } from "../../../../../../../../lib/public-route-upload-route";

/**
 * Ägaren 2026-12-06: ladda upp GPS-spår (GPX) för en löpare på resultatsidan, utan inloggning. Bakom samma grind som de andra
 * publika API:erna (träningsgruppens synlighet); tjänsten kräver dessutom att tävlingen är publicerad och att löparen har ett
 * publicerat resultat, och ersätter aldrig ett spår som redan finns.
 */
export async function POST(request: Request, { params }: { params: Promise<{ raceId: string; publicResultId: string }> }) {
  const { raceId, publicResultId } = await params;
  return publicRaceResponse(raceId, () => publicRouteUploadRoute(db, request, raceId, publicResultId));
}
