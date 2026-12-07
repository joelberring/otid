import { notFound } from "next/navigation";
import { cachedPublicResultDetail } from "../../../../../lib/public-race-data";
import { PublicResultDetail } from "../../../../../components/public-result-detail";
import { raceStaff, requirePublicRace } from "../../../../../lib/public-race-gate";
import { PreviewBanner } from "../../../../../components/public-race/preview-banner";
import { RaceSubpageHead } from "../../../../../components/public-race/race-subpage-head";
import { currentLanguage } from "../../../../../lib/language-server";
import { raceLook } from "../../../../../lib/race-look";

export const dynamic = "force-dynamic";

/** En deltagares resultat. Översynen 2026-11-29 (B4): tävlingens huvud med flikarna och deltagarens fakta i definitionsrutan. */
export default async function PublicResultDetailPage({ params }: { params: Promise<{ raceId: string; publicResultId: string }> }) {
  const { raceId, publicResultId } = await params;
  const access = await requirePublicRace(raceId);
  const staff = await raceStaff(raceId);
  const [detail, language] = await Promise.all([cachedPublicResultDetail(raceId, publicResultId, { exact: true, staff }), currentLanguage()]);
  if (detail.status === "not-found") notFound();
  return <main className="stack public-page public-list-page" data-race-subpage data-race-look={raceLook(raceId)}>
    <PreviewBanner access={access} language={language} />
    <RaceSubpageHead raceId={raceId} current="results" language={language} />
    <PublicResultDetail raceId={raceId} publicResultId={publicResultId} initial={detail.response} routeUpload={access === "PUBLIC"} />
  </main>;
}
