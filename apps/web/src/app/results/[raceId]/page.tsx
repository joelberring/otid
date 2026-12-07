import { publicRaceSummary, publicStartListPublished, readLatestPublicFrozenRaceFinalization } from "@o-tid/application";
import { PUBLIC_PAGE_INLINE_ROWS, publicPageRows } from "../../../lib/public-race-cache";
import { cachedPublicRadio, cachedPublicRelayResults, cachedPublicResults, cachedStaffResults, exactPublicRaceVersion } from "../../../lib/public-race-data";
import { db } from "../../../lib/db";
import { PublicResultLists } from "../../../components/public-result-lists";
import { RacePageHead } from "../../../components/public-race/race-page-head";
import { sv } from "../../../i18n/sv";
import { analysisClassNames } from "../../../lib/split-analysis";
import { resultListFromPublic } from "../../../lib/lists/result-list-model";
import Link from "next/link";
import { raceStaff, requirePublicRace } from "../../../lib/public-race-gate";
import { PreviewBanner } from "../../../components/public-race/preview-banner";
import { formatRaceDate } from "../../../lib/public-race-format";
import { publicPagesEn } from "../../../i18n/public-en";
import { currentLanguage } from "../../../lib/language-server";
import { joinRaceParts, raceDetails, raceTitle } from "@o-tid/domain";
import { raceLook } from "../../../lib/race-look";

export const dynamic = "force-dynamic";

/** Steg 51: om sträcktidsanalysen finns, en gång per cachad resultatlista (samma objekt för samma tävlingsversion). */
const analysisByResults = new WeakMap<object, boolean>();

export default async function ResultsPage({ params }: { params: Promise<{ raceId: string }> }) {
  const { raceId } = await params;
  const access = await requirePublicRace(raceId);
  // Steg 51: listorna ur cachen per tävlingsversion, samma som API:et. Steg 52: arrangören och funktionärerna läser
  // resultatlistan utan cache och ser gafflingsbilden även när banorna är hemliga publikt.
  const [staff, language] = await Promise.all([raceStaff(raceId), currentLanguage()]);
  const en = language === "en";
  const version = exactPublicRaceVersion(raceId);
  const shared = { exact: true, knownVersion: version };
  const [summary, results, relay, finalization, radio, startList] = await Promise.all([publicRaceSummary(db, raceId),
    (staff ? cachedStaffResults(raceId, shared) : cachedPublicResults(raceId, shared)).then(entry => entry.value),
    cachedPublicRelayResults(raceId, shared).then(entry => entry.value),
    readLatestPublicFrozenRaceFinalization(db, raceId), cachedPublicRadio(raceId, shared).then(entry => entry.value),
    publicStartListPublished(db, raceId)]);
  // Sträcktidsanalysen (PLAN.md steg 16) finns när någon individuell klass har sträcktider.
  let analysis = analysisByResults.get(results);
  if (analysis === undefined) {
    analysis = analysisClassNames(resultListFromPublic(results, relay)).length > 0;
    analysisByResults.set(results, analysis);
  }
  // Steg 51: en stor lista skickas inte med sidan (flera MB HTML per besök); sidan hämtar den cachade listan direkt.
  const inline = publicPageRows(results, relay) <= PUBLIC_PAGE_INLINE_ROWS;
  // Steg F6 (D05): huvudet med flikarna; tidigare länkarna Live och Sträcktidsanalys står nu som flikar.
  return <main className="stack public-page public-list-page" data-race-subpage data-race-look={raceLook(raceId)}>
    <PreviewBanner access={access} language={language} />
    <RacePageHead raceId={raceId} shortCode={summary.shortCode} eventName={summary.eventName} current="results" language={language}
      splits={analysis} startList={startList} meta={raceDetails(summary.eventName, summary.name, [formatRaceDate(summary.raceDate, language)])} />
    {finalization.status === "ok" && <p className="public-list-links">
      <Link href={`/results/${raceId}/finalizations/${finalization.finalizationId}`}>{en ? publicPagesEn.frozenResultsLink : sv.publicFrozenResultsLink}</Link></p>}
    <PublicResultLists raceId={raceId} initial={inline ? { results, relay, radio } : undefined} race={joinRaceParts([raceTitle(summary.eventName, summary.name), summary.raceDate])}
      raceDate={summary.raceDate} />
  </main>;
}
