import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { authenticateUserAccountSession, listHomeNews, listMapProjects, listMyClubs, listMyGroups, listPublicRaces, PUBLIC_RECENT_MAX, PUBLIC_RECENT_STEP
} from "@o-tid/application";
import { zonedDate } from "@o-tid/domain";
import { db } from "../lib/db";
import { accountSessionToken } from "../lib/public-race-gate";
import { demoRacePath, introFilmUrl, mapFilmUrl } from "../lib/intro-film";
import { guestDemoEnabled } from "../lib/guest-demo-route-handlers";
import { currentLanguage } from "../lib/language-server";
import { publicOrigin } from "../lib/public-origin";
import { publicHomeEn } from "../i18n/public-en";
import { SectionHeading } from "../components/ui";
import { sv } from "../i18n/sv";
import { publicRaceSv } from "../i18n/public-race-sv";
import { startEn } from "../i18n/start-en";
import { startSv } from "../i18n/start-sv";
import { SiteFooter } from "../components/about/site-footer";
import { ARTIST_PORTFOLIO_URL, paintingOfTheWeek } from "../lib/weekly-painting";
import { HomeMore, HomePersonal, JoinCode, type Personal } from "../components/home/home-sections";
import { HomeNews } from "../components/home/home-news";
import { HomeParts } from "../components/home/home-parts";
import { HomeTop } from "../components/home/home-top";
import start from "../components/home/start.module.css";
import { AppMark } from "../components/home/app-mark";
import { LanguageProvider } from "../components/language-provider";
import { homeNow, stockholmClock } from "../lib/home-now";
import { joinCodeProblem } from "../lib/join-code";
import { countVisit } from "../lib/visitor-tracking";
import { RaceList, type RaceListTiming } from "../components/public-race/race-list";
import styles from "../components/public-race/public-race.module.css";

export const dynamic = "force-dynamic";
/** Steg F9: titel, beskrivning och delning säger vad O-Tid är (huvudbudskapet), inte «Hitta din tävling». */
export async function generateMetadata(): Promise<Metadata> {
  const text = await currentLanguage() === "en" ? startEn : startSv;
  const url = new URL("/", await publicOrigin()).toString();
  return { title: { absolute: text.metaTitle }, description: text.metaDescription, alternates: { canonical: url },
    openGraph: { title: text.metaTitle, description: text.metaDescription, url, siteName: sv.appName, type: "website" } };
}

type Query = { q?: string | string[]; fler?: string | string[]; visa?: string | string[]; demo?: string | string[]; kodfel?: string | string[] };

/** Förstasidan: så många i Kommande och Genomförda; resten i tävlingslistan. */
const HOME_ROWS = 5;
/** Tävlingslistan: Genomförda först så många, sedan tio till per «Visa fler genomförda». */
const RECENT_FIRST = 8;

/**
 * Förstasidan (steg F9, skisserna E01/E02, ADR-0170 tillägg 2026-11-29) och tävlingslistan (ADR-0172 beslut 4).
 * Förstasidan: de två blocken (vad O-Tid är; det som pågår nu, i dag eller härnäst), Nytt (ADR-0230), de tre delarna, Kommande och
 * Genomförda, Mer (kartbanken, Om O-Tid, filmerna, demon) och för den inloggade Ditt O-Tid med veckans målning (ägaren 2026-11-24).
 * «Har du en kod?» överst, bara i appen eller med ett besked (i appen utan blockets knappar för arrangörer). Tävlingslistan (`/?visa=alla`, sökningen i sidhuvudet `/?q=…`): sökfältet,
 * Pågår nu, Kommande och Genomförda som förut, tomma avsnitt döljs. Bara publicerade tävlingar och inga adminlänkar. Sidan
 * renderas vid varje förfrågan.
 */
export default async function Home({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, language, token, requestHeaders] = await Promise.all([
    searchParams, currentLanguage(), accountSessionToken(), headers()
  ]);
  const search = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const listMode = query.visa === "alla" || typeof query.q === "string" || typeof query.fler === "string";
  // Besöksstatistiken (ägaren 2026-11-22): besökare utan inloggning, räknas efter svaret.
  if (!token) countVisit("HOME", requestHeaders);
  if (listMode) return <RaceListPage search={search} fler={query.fler} language={language} />;

  const [listing, account, news, personalResult] = await Promise.all([
    listPublicRaces(db, { recentLimit: HOME_ROWS }),
    token ? authenticateUserAccountSession(db, { sessionToken: token }) : undefined,
    homeNewsFor(token),
    token ? personalFor(token) : undefined
  ]);
  const signedIn = account?.status === "authenticated";
  const personal = signedIn ? personalResult : undefined;
  const text = language === "en" ? startEn : startSv;
  const home = language === "en" ? publicHomeEn : publicRaceSv.home;
  const nowDate = new Date();
  const today = zonedDate(nowDate, "Europe/Stockholm");
  const film = introFilmUrl(process.env, language), mapFilm = mapFilmUrl(process.env, language);
  const painting = signedIn ? paintingOfTheWeek(nowDate) : undefined;
  const guest = guestDemoEnabled() && !signedIn ? { message: query.demo === "upptaget" ? "busy" as const : query.demo === "fel" ? "failed" as const : undefined }
    : undefined;
  const section = (id: string, title: string, races: typeof listing.upcoming, timing: RaceListTiming, all: { href: string; label: string },
    className: string | undefined) => races.length === 0 ? null : <section className={`${start.raceSection} ${className}`} aria-labelledby={`${id}-rubrik`} id={id}>
      <SectionHeading id={`${id}-rubrik`} title={title} action={<Link className={start.headLink} href={all.href} aria-label={all.label}>{text.all}</Link>} />
      <RaceList races={races.slice(0, HOME_ROWS)} timing={timing} language={language} />
      <Link className={start.footLink} href={all.href}>{all.label}</Link>
    </section>;
  // Radernas datumbricka läser språket ur LanguageProvider (som i /t/ och kartbanken).
  return <LanguageProvider language={language}>
    <main className={start.home} data-home suppressHydrationWarning>
      <AppMark nonce={requestHeaders.get("x-nonce") ?? undefined} />
      <JoinCode language={language} problem={joinCodeProblem(query.kodfel)} className={start.join} />
      <HomeTop now={homeNow(listing, stockholmClock(nowDate))} signedIn={signedIn} language={language} today={today} />
      <div className={start.body}>
        <div className={start.news}><HomeNews items={news} language={language} /></div>
        <div className={start.parts}><HomeParts language={language} signedIn={signedIn} /></div>
        {section("kommande", home.upcoming, listing.upcoming, "UPCOMING", { href: "/?visa=alla#kommande", label: text.allUpcoming }, start.upcoming)}
        {section("senaste", home.recent, listing.recent, "RECENT", { href: "/?visa=alla#senaste", label: text.allResults }, start.recent)}
        <div className={start.more}><HomeMore language={language} demo={demoRacePath()} guest={guest}
          films={[film && { href: film, label: home.introFilm }, mapFilm && { href: mapFilm, label: home.mapFilm }].filter((link): link is { href: string; label: string } => Boolean(link))} /></div>
        {(personal || painting) && <div className={start.personal}>
          {personal && <HomePersonal personal={personal} language={language} />}
          {painting && <figure className={start.painting}>
            <img src={painting.src} width={painting.width} height={painting.height} alt={home.paintingAlt(painting.title)} loading="lazy"
              decoding="async" data-testid="home-painting" />
            <figcaption>{home.paintingCaption} · <a href={ARTIST_PORTFOLIO_URL}>Emm Berring</a></figcaption>
          </figure>}
        </div>}
      </div>
    </main>
    <SiteFooter language={language} home painting={painting} />
  </LanguageProvider>;
}

/** Tävlingslistan och sökningen (`/?visa=alla`, `/?q=…`): som förstasidans listor före steg F9, med sökfältet överst. */
async function RaceListPage({ search, fler, language }: { search: string; fler: string | string[] | undefined; language: "sv" | "en" }) {
  const text = language === "en" ? publicHomeEn : publicRaceSv.home;
  const requested = typeof fler === "string" ? Number.parseInt(fler, 10) : NaN;
  const recentLimit = Number.isFinite(requested) ? Math.min(Math.max(requested, RECENT_FIRST), PUBLIC_RECENT_MAX) : RECENT_FIRST;
  const listing = await listPublicRaces(db, { search, recentLimit });
  const total = listing.ongoing.length + listing.upcoming.length + listing.recent.length;
  const moreHref = `/?${new URLSearchParams({ ...(search ? { q: search } : { visa: "alla" }), fler: String(recentLimit + PUBLIC_RECENT_STEP) })}#senaste`;
  const section = (id: string, title: string, races: typeof listing.ongoing, timing: RaceListTiming, more?: boolean) =>
    races.length === 0 ? null : <section className={start.raceSection} aria-labelledby={`${id}-rubrik`} id={id}>
      <SectionHeading id={`${id}-rubrik`} title={title} />
      <RaceList races={races} timing={timing} language={language} />
      {more && <Link className={styles.more} href={moreHref}>{text.showMore}</Link>}
    </section>;
  return <LanguageProvider language={language}><main className={`public-page ${start.list}`} data-race-list>
    <h1>{text.title}</h1>
    <form className={start.search} role="search" action="/" method="get" id="sok" aria-label={text.searchLabel}>
      <label><span className="visually-hidden">{text.searchLabel}</span><input type="search" name="q" defaultValue={search}
        placeholder={text.searchPlaceholder} maxLength={100} autoComplete="off" enterKeyHint="search" /></label>
      <button className="primary" type="submit">{text.search}</button>
    </form>
    {search && <div className={styles.searchMeta}>
      <p role="status">{total === 0 ? text.noMatch(search) : text.searchHeading(search)}</p>
      <Link href="/?visa=alla">{text.showAll}</Link>
    </div>}
    {section("pagar", text.ongoing, listing.ongoing, "ONGOING")}
    {section("kommande", text.upcoming, listing.upcoming, "UPCOMING")}
    {section("senaste", text.recent, listing.recent, "RECENT", listing.moreRecent)}
    {!search && total === 0 && <p className={start.none}>{text.noneAtAll}</p>}
  </main></LanguageProvider>;
}

/** ADR-0230: nyheterna; ett fel ger inget avsnitt i stället för ett sidfel. */
async function homeNewsFor(sessionToken: string | null) {
  return listHomeNews(db, sessionToken).catch((error: unknown) => { console.error("Startsidans nyheter kunde inte läsas", error); return []; });
}

/** Den inloggades klubbar, träningsgrupper och kartprojekt (bara namnen); ett fel ger en tom del i stället för ett sidfel. */
async function personalFor(sessionToken: string): Promise<Personal> {
  const proof = { sessionToken };
  const logged = <T,>(promise: Promise<T>) => promise.catch((error: unknown) => { console.error("Startsidans egna delar kunde inte läsas", error); return undefined; });
  const [clubs, groups, projects] = await Promise.all([logged(listMyClubs(db, proof)), logged(listMyGroups(db, proof)), logged(listMapProjects(db, proof))]);
  return {
    clubs: clubs?.status === "ok" ? clubs.clubs : [],
    groups: groups?.status === "ok" ? groups.groups : [],
    projects: projects?.status === "ok" ? projects.list.projects.filter(project => project.status === "OPEN") : []
  };
}
