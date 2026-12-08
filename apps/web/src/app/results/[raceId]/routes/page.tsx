import { raceGroupNameDisplay, readPublicLegRoutes } from "@o-tid/application";
import { db } from "../../../../lib/db";
import { RouteMap } from "../../../../components/split-analysis/route-map";
import { routeChoiceSv, splitAnalysisSv } from "../../../../i18n/split-analysis-sv";
import { routeChoiceEn, splitAnalysisEn } from "../../../../i18n/public-en";
import { currentLanguage } from "../../../../lib/language-server";
import { legLabel, splitsHref } from "../../../../lib/split-analysis";
import Link from "next/link";
import { raceStaff, requirePublicRace } from "../../../../lib/public-race-gate";
import { PreviewBanner } from "../../../../components/public-race/preview-banner";
import { shownDisplayName } from "@o-tid/domain";
import { RaceSubpageHead } from "../../../../components/public-race/race-subpage-head";
import { raceLook } from "../../../../lib/race-look";

export const dynamic = "force-dynamic";

/** Vägval på en sträcka (PLAN.md steg 16): löparens väg och andras på samma sträcka. */
export default async function RouteChoicePage({ params, searchParams }: {
  params: Promise<{ raceId: string }>; searchParams: Promise<{ runner?: string | string[]; leg?: string | string[] }>;
}) {
  const [{ raceId }, query] = await Promise.all([params, searchParams]);
  const access = await requirePublicRace(raceId);
  const runner = typeof query.runner === "string" ? query.runner : "";
  const leg = typeof query.leg === "string" ? query.leg : "";
  // Steg 52: banan med kontrollägena bara när banorna är publika, eller för arrangören och funktionärerna.
  const staff = await raceStaff(raceId);
  const [raw, names] = await Promise.all([readPublicLegRoutes(db, raceId, runner, leg, { staff }),
    staff ? "FULL" as const : raceGroupNameDisplay(db, raceId)]);
  // Steg 68: löparnas namn enligt träningsgruppen.
  const data = raw && { ...raw, runners: raw.runners.map(row => ({ ...row, name: shownDisplayName(names, row.name) })) };
  const selected = data?.runners[0];
  const language = await currentLanguage(), en = language === "en";
  const text = en ? routeChoiceEn : routeChoiceSv, legTexts = en ? splitAnalysisEn : splitAnalysisSv;
  // Översynen 2026-11-29 (B4): tävlingens huvud med flikarna (Sträcktider vald); vägen tillbaka till klassens sträcktider under.
  return <main className="stack public-page public-list-page" data-race-subpage data-race-look={raceLook(raceId)}>
    <PreviewBanner access={access} language={language} />
    <RaceSubpageHead raceId={raceId} current="splits" language={language} />
    <section className="public-list-heading">
      <h2>{data ? text.title(legLabel(data.leg, legTexts)) : text.title("")}</h2>
      {selected && <p>{selected.name} · {selected.className} · <Link href={splitsHref(raceId, selected.className)}>{text.back}</Link></p>}
    </section>
    {data ? <><p className="muted">{text.intro}</p><RouteMap raceId={raceId} data={data} /></> : <p className="warning">{text.notFound}</p>}
  </main>;
}
