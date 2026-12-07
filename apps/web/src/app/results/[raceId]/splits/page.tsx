import { publicRaceSummary, publicStartListPublished } from "@o-tid/application";
import { PUBLIC_PAGE_INLINE_ROWS, publicPageRows } from "../../../../lib/public-race-cache";
import { cachedPublicRadio, cachedPublicRelayResults, cachedPublicResults, cachedPublicRouteIndex, exactPublicRaceVersion } from "../../../../lib/public-race-data";
import { db } from "../../../../lib/db";
import { SplitAnalysis } from "../../../../components/split-analysis/split-analysis";
import { RacePageHead } from "../../../../components/public-race/race-page-head";
import { formatRaceDate } from "../../../../lib/public-race-format";
import { currentLanguage } from "../../../../lib/language-server";
import { requirePublicRace } from "../../../../lib/public-race-gate";
import { PreviewBanner } from "../../../../components/public-race/preview-banner";
import { raceDetails } from "@o-tid/domain";
import { raceLook } from "../../../../lib/race-look";

export const dynamic = "force-dynamic";

/** Publik sträcktidsanalys per klass (PLAN.md steg 16), med länkar till vägval när karta och rutter finns. */
export default async function SplitAnalysisPage({ params, searchParams }: {
  params: Promise<{ raceId: string }>; searchParams: Promise<{ class?: string | string[] }>;
}) {
  const [{ raceId }, query, language] = await Promise.all([params, searchParams, currentLanguage()]);
  const access = await requirePublicRace(raceId);
  const version = exactPublicRaceVersion(raceId);
  const shared = { exact: true, knownVersion: version };
  const [summary, results, relay, routes, radio, startList] = await Promise.all([publicRaceSummary(db, raceId),
    cachedPublicResults(raceId, shared).then(entry => entry.value),
    cachedPublicRelayResults(raceId, shared).then(entry => entry.value),
    cachedPublicRouteIndex(raceId, { exact: true }).then(entry => entry.value),
    cachedPublicRadio(raceId, shared).then(entry => entry.value), publicStartListPublished(db, raceId)]);
  const className = typeof query.class === "string" ? query.class : null;
  // Samma SSR-gräns som /results/[raceId]: en stor tävling (> 400 rader) hämtas via det cachade API:et i stället för 7 MB HTML.
  const inline = publicPageRows(results, relay) <= PUBLIC_PAGE_INLINE_ROWS;
  // Steg F6 (D06): samma huvud och flikar som resultaten; analysen är fliken Sträcktider.
  return <main className="stack public-page public-list-page" data-race-subpage data-race-look={raceLook(raceId)}>
    <PreviewBanner access={access} language={language} />
    <RacePageHead raceId={raceId} shortCode={summary.shortCode} eventName={summary.eventName} current="splits" language={language}
      startList={startList} meta={raceDetails(summary.eventName, summary.name, [formatRaceDate(summary.raceDate, language)])} />
    <SplitAnalysis raceId={raceId} initial={inline ? { results, relay, radio } : undefined} routeLegs={routes.legs} initialClass={className} />
  </main>;
}
