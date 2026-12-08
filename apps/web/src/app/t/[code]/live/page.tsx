import { notPublishedEn } from "../../../../i18n/workspace-last-en";
import type { Metadata } from "next";
import { NO_INDEX_ROBOTS } from "../../../../lib/no-index";
import { sv } from "../../../../i18n/sv";
import { liveSv } from "../../../../i18n/live-sv";
import { publicRaceSv } from "../../../../i18n/public-race-sv";
import { cachedPublicLive } from "../../../../lib/public-race-data";
import { loadRaceHub, requireRaceHub } from "../../../../lib/public-race-hub";
import { formatRaceDate, hasSplitAnalysis } from "../../../../lib/public-race-format";
import { RacePageHead } from "../../../../components/public-race/race-page-head";
import { PreviewBanner } from "../../../../components/public-race/preview-banner";
import { PublicLive } from "../../../../components/public-live/public-live";
import { raceDetails } from "@o-tid/domain";
import { liveEn } from "../../../../i18n/public-en";
import { currentLanguage } from "../../../../lib/language-server";
import { raceLook } from "../../../../lib/race-look";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const hub = await loadRaceHub((await params).code, { includeRoutes: false });
  if (!hub) return { title: `${(await currentLanguage() === "en" ? notPublishedEn : publicRaceSv.notPublished).title} – ${sv.appName}`, robots: NO_INDEX_ROBOTS };
  const text = await currentLanguage() === "en" ? liveEn : liveSv;
  return { title: `${text.metaTitle(hub.eventName)} – ${sv.appName}`, robots: NO_INDEX_ROBOTS };
}

/**
 * Live för publiken (PLAN.md steg 30) på tävlingssidans korta adress: senast i mål, ledare per klass, radiopassager och de
 * löpare och klubbar som besökaren följer. Samma grind som tävlingssidan (opublicerad eller dold ger samma 404).
 */
export default async function LivePage({ params }: Params) {
  const hub = await requireRaceHub((await params).code, { includeRoutes: false });
  const initial = (await cachedPublicLive(hub.raceId, { exact: true })).value;
  const language = await currentLanguage();
  // Steg F6 (D09): listsidornas huvud med flikarna; Live är en av dem.
  return <main className="stack public-page public-list-page" data-race-subpage data-race-look={raceLook(hub.raceId)}>
    <PreviewBanner access={hub.access} language={language} />
    <RacePageHead raceId={hub.raceId} shortCode={hub.shortCode} eventName={hub.eventName} current="live" language={language}
      splits={hub.hasResults && hasSplitAnalysis(hub.raceType)} startList={hub.startListPublished}
      meta={raceDetails(hub.eventName, hub.raceName, [formatRaceDate(hub.raceDate, language)])} />
    <PublicLive raceId={hub.raceId} initial={initial} />
  </main>;
}
