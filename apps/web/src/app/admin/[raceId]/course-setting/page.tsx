import { notFound } from "next/navigation";
import { recordRaceVisit } from "@o-tid/application";
import { CourseSettingPage } from "../../../../components/course-setting/course-setting-page";
import { logServerError } from "../../../../lib/server-error-log";
import { db } from "../../../../lib/db";
import { accountSessionToken } from "../../../../lib/public-race-gate";

export const dynamic = "force-dynamic";

/** Steg 62 (ADR-0180): banläggningen i webben. Bara administratör (API:t kontrollerar); banorna är hemliga (ADR-0176). */
export default async function Page({ params }: { params: Promise<{ raceId: string }> }) {
  const { raceId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(raceId)) notFound();
  // Steg F4: «Fortsätt där du var» i Mitt O-Tid.
  await recordRaceVisit(db, { raceId, sessionToken: await accountSessionToken() }).catch(error => logServerError("organizer-account", "recordRaceVisit", error));
  return <CourseSettingPage raceId={raceId} />;
}
