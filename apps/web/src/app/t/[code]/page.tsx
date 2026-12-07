import { notPublishedEn } from "../../../i18n/workspace-last-en";
import type { Metadata } from "next";
import { NO_INDEX_ROBOTS } from "../../../lib/no-index";
import Link from "next/link";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { sv } from "../../../i18n/sv";
import { publicRaceSv } from "../../../i18n/public-race-sv";
import { raceTypeSv } from "../../../i18n/race-type-sv";
import { radioSv } from "../../../i18n/radio-sv";
import { loadRaceHub, requireRaceHub } from "../../../lib/public-race-hub";
import { publicOrigin } from "../../../lib/public-origin";
import { displayAddress, formatRaceDate, formatRaceInstant, hasSplitAnalysis, raceHubPath, todayIn } from "../../../lib/public-race-format";
import { raceTypeProfile } from "../../../lib/race-sections";
import { PreviewBanner } from "../../../components/public-race/preview-banner";
import { PublicLinkShare } from "../../../components/public-link-share";
import { Facts } from "../../../components/ui";
import { raceInfoSv } from "../../../i18n/race-info-sv";
import { SelfRegistrationForm } from "../../../components/self-registration/self-registration-form";
import { CardChangeWishForm } from "../../../components/self-registration/card-change-wish-form";
import styles from "../../../components/public-race/public-race.module.css";
import { raceDetails, shownRaceName } from "@o-tid/domain";
import { hubEn, hubMoreEn, publicLinksEn, raceInfoViewEn, racePageEn, raceTypeNamesEn } from "../../../i18n/public-en";
import { currentLanguage } from "../../../lib/language-server";
import { raceGroupNameDisplay, readBingoLeaderboard, readMastermindStandings, readSelfRegistrationInfo, visiblePictureUrl,
  readCardChangeWishInfo } from "@o-tid/application";
import { LiveBingoBoard } from "../../../components/bingo/bingo-board";
import { LiveMastermindBoard } from "../../../components/mastermind/mastermind-board";
import { db } from "../../../lib/db";
import { demoRacePath } from "../../../lib/intro-film";
import { accountSessionToken } from "../../../lib/public-race-gate";
import { countVisit } from "../../../lib/visitor-tracking";
import { bingoEn } from "../../../i18n/bingo-en";
import { bingoSv } from "../../../i18n/bingo-sv";
import { raceLook } from "../../../lib/race-look";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const hub = await loadRaceHub((await params).code);
  const en = await currentLanguage() === "en";
  if (!hub) return { title: `${(await currentLanguage() === "en" ? notPublishedEn : publicRaceSv.notPublished).title} – ${sv.appName}`, robots: NO_INDEX_ROBOTS };
  const title = `${hub.eventName} – ${sv.appName}`;
  const text = publicRaceSv.hub;
  const description = `${raceDetails(hub.eventName, hub.raceName, [formatRaceDate(hub.raceDate, en ? "en" : "sv")], ", ")}. ` +
    (en ? hubMoreEn.metaLists : `${text.startList}, ${text.results.toLowerCase()} och sträcktider.`);
  const url = new URL(raceHubPath(hub.shortCode), await publicOrigin()).toString();
  return { title, description, alternates: { canonical: url }, openGraph: { title, description, url, siteName: sv.appName, type: "website" }, robots: NO_INDEX_ROBOTS };
}

/**
 * Tävlingssidan (ADR-0172 beslut 4, steg F6 skisserna D03, D04a och D04b) med kort adress: navet för besökare. Namnet, en
 * definitionsruta (datum, första start, typ, arrangör), arrangörens text och rutnätet med vägarna vidare (Resultat, Sträcktider,
 * Startlista, Live; radio och vägval när de finns). Den väg som gäller nu är lila: startlistan före tävlingsdagen, Live under och
 * resultaten efter. Arrangemangets bild till höger på datorn (en liten ruta bredvid namnet i telefonen), annars arrangörsklubbens
 * bild som liten ruta; en bild som visar tävlingskartan syns först efter tävlingen (servern avgör). Sist senaste uppdatering och
 * adressen att dela.
 */
export default async function RaceHubPage({ params }: Params) {
  const hub = await requireRaceHub((await params).code);
  // PLAN.md steg 40: en fest har en egen sida under /fest/, så att den kan stängas för robotar utan att röra tävlingarna.
  if (hub.raceType === "PARTY") redirect(`/fest/${hub.shortCode}`);
  const path = raceHubPath(hub.shortCode);
  const token = await accountSessionToken();
  const [language, origin, names, bingoBoard, mastermindBoard, eventPicture, clubPicture, registration, cardChangeWish] = await Promise.all([
    currentLanguage(),
    publicOrigin(),
    raceGroupNameDisplay(db, hub.raceId),
    // ADR-0225: bingons topplista (bara på träningsdagen).
    hub.bingo ? readBingoLeaderboard(db, { raceId: hub.raceId, staff: false }) : undefined,
    // ADR-0228: Mastermind med kontroller (bara en träning, bara på träningsdagen och när något spel finns).
    hub.raceType === "TRAINING" ? readMastermindStandings(db, { raceId: hub.raceId, staff: false }) : undefined,
    visiblePictureUrl(db, "event", hub.eventId, token),
    hub.organiserClubId ? visiblePictureUrl(db, "club", hub.organiserClubId, token) : null,
    // Översynen 2026-11-29 (C): öppen registrering är en av rutnätets vägar (och den som gäller nu).
    hub.bingo ? undefined : readSelfRegistrationInfo(db, hub.raceId).catch(() => undefined),
    // Ägaren 2026-12-06: «Anmäl brickbyte» (bara när arrangören slagit på det, till och med tävlingsdagen).
    readCardChangeWishInfo(db, hub.raceId).catch(() => undefined)
  ]);
  const en = language === "en";
  const text = en ? hubEn : publicRaceSv.hub, page = en ? racePageEn : publicRaceSv.page, links = en ? publicLinksEn : publicRaceSv.links;
  const bingoText = en ? bingoEn.runner : bingoSv.runner;
  // Besöksstatistiken (ägaren 2026-11-22): demotävlingen (OTID_DEMO_RACE) öppnad av en besökare utan inloggning.
  if (path === demoRacePath() && !token) countVisit("DEMO_RACE", await headers());
  const address = displayAddress(origin, path);
  const hasStartSection = raceTypeProfile(hub.raceType).course.some(section => section.id === "START");
  const today = todayIn(hub.timeZone);
  const when = hub.raceDate > today ? "BEFORE" : hub.raceDate === today ? "TODAY" : "AFTER";
  const typeName = en ? raceTypeNamesEn[hub.raceType] : raceTypeSv.types[hub.raceType].name;
  const raceName = shownRaceName(hub.eventName, hub.raceName);
  const facts = [{ key: "date", label: page.date, value: formatRaceDate(hub.raceDate, language) },
    { key: "start", label: page.firstStart, value: hub.firstStartTime ? clockText(hub.firstStartTime, language) : null },
    { key: "type", label: page.type, value: raceName ? `${typeName} · ${raceName}` : typeName },
    { key: "organiser", label: page.organiser, value: hub.organiserName }];
  // Ägaren 2026-12-06: de flesta letar resultat – direktanmälan och brickbyte är två små knappar under vägarna, inte en egen väg.
  const now = (id: "starts" | "live" | "results") => (when === "BEFORE" && id === "starts") || (when === "TODAY" && id === "live")
    || (when === "AFTER" && id === "results");
  const way = (id: string, href: string, title: string, help: string, current = false) => <li key={id}>
    <Link className={styles.way} href={href} data-current={current || undefined}><strong>{title}</strong><span>{help}</span></Link></li>;
  const ways = [
    way("results", `/results/${hub.raceId}`, text.results, hub.hasResults ? (when === "TODAY" ? page.resultsNow : page.perClass) : page.resultsBefore,
      now("results")),
    hub.hasResults && hasSplitAnalysis(hub.raceType) && way("splits", `/results/${hub.raceId}/splits`, links.splits, page.perLeg),
    hub.startListPublished ? way("starts", `/starts/${hub.raceId}`, text.startList, page.perClass, now("starts"))
      : hasStartSection && !hub.bingo && <li key="starts"><div className={styles.way} data-pending><strong>{text.startList}</strong>
        <span>{page.startListLater}</span></div></li>,
    way("live", `${path}/live`, links.live, when === "BEFORE" ? page.liveBefore : when === "TODAY" ? page.liveNow : page.liveAfter, now("live")),
    hub.radio && way("radio", `${path}/live#live-radio`, en ? hubMoreEn.radioTitle : radioSv.hub.title, en ? hubMoreEn.radioHelp : radioSv.hub.help),
    hub.routes && way("routes", `/results/${hub.raceId}/routes`, page.routes, text.routesHelp)
  ];
  const thumb = eventPicture ?? clubPicture;
  return <main className={`public-page ${styles.hub}`} data-race-look={raceLook(hub.raceId)} data-race-hub>
    <PreviewBanner access={hub.access} language={language} />
    <p className={styles.crumbs}><Link href="/">{page.allRaces}</Link> · <span>{hub.eventName}</span></p>
    <div className={styles.hubBody}>
      <div className={styles.hubMain}>
        <div className={styles.hubTitle} data-figure={eventPicture ? "" : undefined}>
          {thumb && <img className={styles.hubThumb} src={thumb} alt={eventPicture ? page.eventPicture(hub.eventName)
            : page.clubPicture(hub.organiserName ?? "")} width={80} height={60} decoding="async" data-testid="hub-thumb" />}
          <h1>{hub.eventName}</h1>
        </div>
        <Facts items={facts} columns={factColumns(facts.filter(fact => fact.value).length)} label={en ? raceInfoViewEn.title : raceInfoSv.view.title} testId="hub-facts" />
        {hub.info && <section className={styles.hubInfo} aria-label={en ? raceInfoViewEn.title : raceInfoSv.view.title} data-testid="race-info">
          <p>{hub.info}</p></section>}
        {hub.bingo && <section className={styles.bingoStart} aria-label={bingoText.hubCta[hub.bingoMode ?? "BINGO"]}>
          {/* Ägaren 2026-11-17: supertydligt var man anmäler sig – en stor knapp, sedan reglerna och topplistan. */}
          <Link className={styles.bingoCta} href={`${path}/bingo`} data-testid="hub-bingo">
            <strong>{bingoText.hubCta[hub.bingoMode ?? "BINGO"]}</strong><span>{bingoText.hubCtaHelp}</span></Link>
          <h2>{bingoText.hubRules}</h2>
          <ol className={styles.bingoRules}>{bingoText.guide[hub.bingoMode ?? "BINGO"].map(item => <li key={item.text}><span aria-hidden="true">{item.icon}</span>
            <span>{item.text}</span></li>)}</ol>
        </section>}
        <ul className={styles.ways} aria-label={text.navigation}>{ways}</ul>
        {/* En bingoträning har sin egen anmälan på löparsidan; den vanliga anmälan här skulle bara förvirra. */}
        {((!hub.bingo && registration?.open) || cardChangeWish?.open) && <div id="anmal" className={styles.quickActions} data-testid="hub-quick-actions">
          {!hub.bingo && <SelfRegistrationForm raceId={hub.raceId} startList={hub.startListPublished} names={names} collapsible openOnHash="anmal" toggleLabel={page.directEntry} />}
          {cardChangeWish?.open && <CardChangeWishForm raceId={hub.raceId} info={cardChangeWish} />}
        </div>}
        {bingoBoard && <LiveBingoBoard raceId={hub.raceId} initial={bingoBoard} />}
        {mastermindBoard && <LiveMastermindBoard raceId={hub.raceId} initial={mastermindBoard} />}
        <div className={styles.hubFoot}>
          {hub.lastUpdate && <span>{text.lastUpdate} <time dateTime={hub.lastUpdate}>{formatRaceInstant(hub.lastUpdate, hub.timeZone, language)}</time></span>}
          <span><span className="visually-hidden">{text.address}: </span><span translate="no">{address}</span></span>
          <PublicLinkShare path={path} title={hub.eventName} />
        </div>
      </div>
      {eventPicture && <figure className={styles.hubFigure}>
        <img src={eventPicture} alt={page.eventPicture(hub.eventName)} width={640} height={480} decoding="async" data-testid="hub-picture" />
        <figcaption>{page.pictureCaption}</figcaption>
      </figure>}
    </div>
  </main>;
}

/** Definitionsrutan i en rad på datorn: fyra eller tre spalter efter hur många fakta som finns, annars två. */
const factColumns = (count: number) => count >= 4 ? 4 as const : count === 3 ? 3 as const : 2 as const;

/** Klockslag med punkt på svenska (docs/form.md «Text»): 18.30; på engelska 18:30. */
const clockText = (time: string, language: "sv" | "en") => language === "sv" ? time.replace(":", ".") : time;
