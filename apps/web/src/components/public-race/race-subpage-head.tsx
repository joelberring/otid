import { publicRaceSummary, publicStartListPublished } from "@o-tid/application";
import { raceDetails } from "@o-tid/domain";
import { db } from "../../lib/db";
import type { Language } from "../../lib/language";
import { formatRaceDate, hasSplitAnalysis } from "../../lib/public-race-format";
import { RacePageHead, type RacePage } from "./race-page-head";

/**
 * Översynen 2026-11-29 (B4): tävlingens undersidor (en deltagares resultat, fastställda resultat, vägval) har samma huvud som
 * listsidorna – brödsmulan, namnet med datumet som man säger det och flikarna; i telefonen «‹ Tävlingen» i stället för sidhuvudet
 * (sidans `main` har `data-race-subpage`).
 */
export async function RaceSubpageHead({ raceId, current, language }: { raceId: string; current: RacePage; language: Language }) {
  const [summary, startList] = await Promise.all([publicRaceSummary(db, raceId), publicStartListPublished(db, raceId)]);
  return <RacePageHead raceId={raceId} shortCode={summary.shortCode} eventName={summary.eventName} current={current} language={language}
    splits={hasSplitAnalysis(summary.raceType)} startList={startList}
    meta={raceDetails(summary.eventName, summary.name, [formatRaceDate(summary.raceDate, language)])} />;
}
