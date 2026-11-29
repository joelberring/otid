import type { Metadata } from "next";
import { headers } from "next/headers";
import { listHomeNews } from "@o-tid/application";
import { OrganizerWorkspace } from "../../components/organizer-workspace";
import { db } from "../../lib/db";
import { googleLoginEnabled } from "../../lib/google-login-enabled";
import { demoRacePath, introFilmUrl } from "../../lib/intro-film";
import { currentLanguage } from "../../lib/language-server";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { accountSessionToken } from "../../lib/public-race-gate";
import { logServerError } from "../../lib/server-error-log";
import { countVisit } from "../../lib/visitor-tracking";

/** Översynen 2026-11-17: navet heter Mitt O-Tid (sidtiteln också). */
export async function generateMetadata(): Promise<Metadata> {
  return { title: `${await currentLanguage() === "en" ? organizerEn.yourEvents : organizerSv.yourEvents} – O-Tid` };
}

// ADR-0205: knappen "Logga in med Google" följer serverns miljö när sidan visas, inte när avbildningen byggs.
export const dynamic = "force-dynamic";

export default async function OrganizerPage() {
  // Besöksstatistiken (ägaren 2026-11-22): Skapa konto/logga in visad för en besökare utan sessionskaka.
  const token = await accountSessionToken();
  if (!token) countVisit("SIGN_IN", await headers());
  const language = await currentLanguage();
  // Steg F4: «Nytt i O-Tid» är den senaste allmänna nyheten (klubbarnas står på klubbsidan); filmen och demotävlingen för Kom igång.
  const news = token ? (await listHomeNews(db, token).catch((error: unknown) => { logServerError("organizer", "listHomeNews", error); return []; }))
    .find(item => !item.clubName) : undefined;
  return <OrganizerWorkspace googleEnabled={googleLoginEnabled()} signedIn={Boolean(token)} news={news}
    film={introFilmUrl(process.env, language)} demoRace={demoRacePath()} />;
}
