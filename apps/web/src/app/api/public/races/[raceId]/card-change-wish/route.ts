import { db } from "../../../../../../lib/db";
import { publicRaceResponse } from "../../../../../../lib/public-race-gate";
import { cardChangeWishRoute } from "../../../../../../lib/card-change-wish-route";

/**
 * Ägaren 2026-12-06: «Anmäl brickbyte» på tävlingssidan. Ingen inloggning. Bakom samma grind som de andra publika API:erna;
 * tjänsten kräver dessutom att tävlingen är publicerad och att valet är på (en förhandsvisning sparar inget).
 */
export async function POST(request: Request, { params }: { params: Promise<{ raceId: string }> }) {
  const { raceId } = await params;
  return publicRaceResponse(raceId, () => cardChangeWishRoute(db, request, raceId));
}
