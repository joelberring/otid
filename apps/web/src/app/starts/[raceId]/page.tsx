import { publicRaceSummary } from "@o-tid/application";
import { raceDetails } from "@o-tid/domain";
import { cachedPublicStartList, PUBLIC_PAGE_INLINE_ROWS } from "../../../lib/public-race-data";
import { db } from "../../../lib/db";
import { PublicStartList } from "../../../components/public-start-list";
import { RacePageHead } from "../../../components/public-race/race-page-head";
import { requirePublicRace } from "../../../lib/public-race-gate";
import { PreviewBanner } from "../../../components/public-race/preview-banner";
import { currentLanguage } from "../../../lib/language-server";
import { formatRaceDate, hasSplitAnalysis } from "../../../lib/public-race-format";
import { raceLook } from "../../../lib/race-look";

export const dynamic = "force-dynamic";

/** Den publicerade startlistan (PLAN.md steg 13) med listsidornas huvud och flikar (steg F6). */
export default async function Page({ params }: { params: Promise<{ raceId: string }> }) {
  const { raceId } = await params;
  const access = await requirePublicRace(raceId);
  const language = await currentLanguage();
  const [summary, published] = await Promise.all([publicRaceSummary(db, raceId), cachedPublicStartList(raceId, { exact: true }).then(entry => entry.value)]);
  return <main className="stack public-page public-list-page" data-race-subpage data-race-look={raceLook(raceId)}>
    <PreviewBanner access={access} language={language} />
    <RacePageHead raceId={raceId} shortCode={summary.shortCode} eventName={summary.eventName} current="starts" language={language}
      splits={hasSplitAnalysis(summary.raceType)} meta={raceDetails(summary.eventName, summary.name, [formatRaceDate(summary.raceDate, language)])} />
    <PublicStartList key={raceId} raceId={raceId}
      initial={published && published.content.classes.reduce((sum, row) => sum + row.entries.length, 0) > PUBLIC_PAGE_INLINE_ROWS ? undefined : published} />
  </main>;
}
