import { raceGroupNameDisplay, readPublicFrozenRaceResults } from "@o-tid/application";
import { maskPublicNames } from "@o-tid/domain";
import { notFound } from "next/navigation";
import { PublicFrozenRaceResults } from "../../../../../components/public-frozen-race-results";
import { currentLanguage } from "../../../../../lib/language-server";
import { db } from "../../../../../lib/db";
import { requirePublicRace } from "../../../../../lib/public-race-gate";
import { PreviewBanner } from "../../../../../components/public-race/preview-banner";
import { RaceSubpageHead } from "../../../../../components/public-race/race-subpage-head";
import { raceLook } from "../../../../../lib/race-look";

export const dynamic = "force-dynamic";

/** De fastställda resultaten. Översynen 2026-11-29 (B4): i det publika skalet med tävlingens huvud och flikarna. */
export default async function PublicFrozenRaceResultsPage({ params }: { params: Promise<{ raceId: string; finalizationId: string }> }) {
  const { raceId, finalizationId } = await params;
  const [language, access] = await Promise.all([currentLanguage(), requirePublicRace(raceId)]);
  const [result, nameDisplay] = await Promise.all([
    readPublicFrozenRaceResults(db, raceId, finalizationId),
    raceGroupNameDisplay(db, raceId)
  ]);
  if (result.status !== "ok") notFound();
  return <main className="stack public-page public-list-page" data-race-subpage data-race-look={raceLook(raceId)}>
    <PreviewBanner access={access} language={language} />
    <RaceSubpageHead raceId={raceId} current="results" language={language} />
    <PublicFrozenRaceResults raceId={raceId} result={maskPublicNames(result.response, nameDisplay)} language={language} />
  </main>;
}
