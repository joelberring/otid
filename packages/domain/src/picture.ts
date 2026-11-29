/**
 * Steg F5 (ADR-0230 tillägg 2026-11-29, docs/form.md «Bilder»): en klubbs, ett arrangemangs eller ett kartprojekts egen bild
 * syns för alla där klubben, arrangemanget eller kartan redan visas. Undantaget: en bild som arrangören har märkt «visar
 * tävlingskartan» syns för andra än arrangörerna först när tävlingen är över (banan och kartan visas aldrig före, ADR-0176).
 */
export interface PictureRace {
  /** Loppets datum (ÅÅÅÅ-MM-DD) i arrangemangets tidszon. */
  readonly raceDate: string;
  /** Resultaten är fastställda («Resultaten är klara»). */
  readonly resultsFinal: boolean;
}

/** Loppet är genomfört: resultaten är fastställda eller loppets dag har passerat (`today` i arrangemangets tidszon). */
export const raceIsOver = (race: PictureRace, today: string): boolean => race.resultsFinal || race.raceDate < today;

/**
 * Får arrangemangets bild visas för den som inte är arrangör? Alltid, utom när bilden visar tävlingskartan: då först när alla
 * arrangemangets lopp är genomförda. Ett arrangemang utan lopp räknas inte som genomfört.
 */
export function eventPictureIsPublic(input: { showsFullMap: boolean; races: readonly PictureRace[]; today: string }): boolean {
  if (!input.showsFullMap) return true;
  return input.races.length > 0 && input.races.every(race => raceIsOver(race, input.today));
}

/** Bildens format i listorna: 4:3. Uppladdningen godtar en liten avrundning (±1 px på höjden). */
export function pictureHasListFormat(width: number, height: number): boolean {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && Math.abs(width * 3 - height * 4) <= 4;
}
