"use client";

import { raceTabsEn } from "../../i18n/race-tabs-en";
import { raceTabsSv } from "../../i18n/race-tabs-sv";
import { workspacePath, type SectionId } from "../../lib/race-sections";
import { useRaceNav } from "../app-tabs/race-nav";
import { useTexts } from "../language-provider";
import { BackLink } from "../ui";

/**
 * Översynen 2026-11-29 (A3, B7): «‹ tävlingen» överst på arrangemangets egna sidor (kartor till starten, import, festetiketter,
 * ledarens övning) tillbaka till delen i arbetsytan. I telefonen har tävlingens sidhuvud redan «‹», så länken döljs där – utom för
 * den som inte har tävlingens sidhuvud (ingen roll i arrangemanget).
 */
export function RaceBack({ raceId, section, testId }: { raceId: string; section?: SectionId | undefined; testId?: string | undefined }) {
  const text = useTexts(raceTabsSv, raceTabsEn);
  const nav = useRaceNav();
  const name = nav?.context.eventName || text.race;
  return <BackLink href={workspacePath(raceId, section)} label={name} ariaLabel={text.backTo(name)} phone={!nav} testId={testId} />;
}
