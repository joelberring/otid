/**
 * Egen känsla för en enskild tävlings publika sidor (ägaren 2026-12-07): Stockholm by Night 2026 får PM:ets svartvita
 * skräckkänsla – rubriker i Zombies Brainless (klubbens fil, samma som på centrumok.se), brödtexten på tävlingssidan i Times.
 * Bara för den här tävlingen; alla andra sidor är oförändrade. CSS:en ligger i globals.css under `[data-race-look="sbn"]`.
 */
const LOOKS: Readonly<Record<string, "sbn">> = { "69719334-630b-48d0-804c-a736b1ca45d6": "sbn" };

export function raceLook(raceId: string | null | undefined): "sbn" | undefined {
  return raceId ? LOOKS[raceId] : undefined;
}
