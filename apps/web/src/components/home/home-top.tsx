import Link from "next/link";
import type { PublicRaceListItem } from "@o-tid/application";
import { joinRaceParts, shownRaceName } from "@o-tid/domain";
import { publicRaceSv } from "../../i18n/public-race-sv";
import { publicLinksEn, raceTypeNamesEn } from "../../i18n/public-en";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { startEn } from "../../i18n/start-en";
import { startSv } from "../../i18n/start-sv";
import type { HomeNow } from "../../lib/home-now";
import { humanDate } from "../../lib/human-date";
import type { Language } from "../../lib/language";
import { hasSplitAnalysis, raceHubPath } from "../../lib/public-race-format";
import styles from "./home-top.module.css";

/** Banan som dekor i det lila blockets hörn (skissen E01): starttriangeln, två kontroller och målets dubbelring. */
function CourseMark() {
  return <svg className={styles.mark} viewBox="0 0 520 320" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round">
      <line x1="239" y1="216" x2="276" y2="164" /><line x1="335" y1="154" x2="375" y2="181" /><line x1="424" y1="165" x2="438" y2="128" />
      <path transform="translate(215 250) rotate(35)" d="M0 -42.5 L37.0 21.2 L-37.0 21.2 Z" />
      <circle cx="300" cy="130" r="34" /><circle cx="410" cy="205" r="34" /><circle cx="452" cy="88" r="34" /><circle cx="452" cy="88" r="21" />
    </g>
  </svg>;
}

/**
 * Förstasidans topp (steg F9, skisserna E01/E02, ADR-0170 tillägg 2026-11-29): två block över hela bredden. Till vänster det lila
 * blocket – vad O-Tid är, Skapa konto och Logga in (inloggad: Till Mitt O-Tid) –, till höger det som händer: gult «Pågår nu»
 * eller «I dag» med dagens lopp, annars ljust «Nästa» och «Senaste resultat» (`lib/home-now.ts`). Proportionerna står i
 * `--home-split` (home-top.module.css), så att blocken lätt kan byta vikt. I telefonen under varandra.
 */
export function HomeTop({ now, signedIn, language, today }: { now: HomeNow; signedIn: boolean; language: Language; today: string }) {
  const text = language === "en" ? startEn : startSv;
  return <section className={styles.top} aria-labelledby="start-rubrik" data-testid="home-top"><div className={now.kind === "none"
    ? `${styles.grid} ${styles.alone}` : styles.grid}>
    <div className={styles.lead} data-testid="home-lead">
      <CourseMark />
      <h1 id="start-rubrik">{text.titleLines.map((line, index) => <span key={index}>{index > 0 && " "}{line}</span>)}</h1>
      <p className={styles.leadText}><span className={styles.long}>{text.lead}</span><span className={styles.short}>{text.leadShort}</span></p>
      <p className={styles.actions}>
        {signedIn ? <Link className={styles.filled} href="/organizer">{text.toMyOtid}</Link> : <>
          <Link className={styles.filled} href="/organizer?konto=skapa">{text.createAccount}</Link>
          <Link className={styles.outline} href="/organizer">{text.signIn}</Link>
        </>}
      </p>
    </div>
    {now.kind !== "none" && <HomeNowBlock now={now} language={language} today={today} />}
  </div></section>;
}

function HomeNowBlock({ now, language, today }: { now: Exclude<HomeNow, { kind: "none" }>; language: Language; today: string }) {
  const text = language === "en" ? startEn : startSv;
  const links = language === "en" ? publicLinksEn : publicRaceSv.links;
  const typeName = (race: PublicRaceListItem) => language === "en" ? raceTypeNamesEn[race.raceType] : raceTypeSv.types[race.raceType].name;
  const time = (value: string) => language === "en" ? value : value.replace(":", ".");
  const date = (value: string) => humanDate(value, language, today);
  const yellow = now.kind !== "next";
  const label = now.kind === "now" ? text.nowTitle : now.kind === "today" ? text.todayTitle : text.nextTitle;
  const item = (race: PublicRaceListItem, when: "now" | "today" | "next" | "latest") => {
    const meta = joinRaceParts([when === "today" && race.firstStartTime ? text.firstStart(time(race.firstStartTime)) : undefined,
      when === "next" || when === "latest" ? date(race.raceDate) : undefined, shownRaceName(race.eventName, race.raceName), typeName(race),
      race.organiserName]);
    const shown = [
      when === "now" && race.raceType !== "PARTY" && <Link key="live" href={`${raceHubPath(race.shortCode)}/live`}>{links.live}</Link>,
      (when === "now" || when === "latest") && <Link key="results" href={`/results/${race.raceId}`}>{links.results}</Link>,
      when === "latest" && hasSplitAnalysis(race.raceType) && <Link key="splits" href={`/results/${race.raceId}/splits`}>{links.splits}</Link>,
      (when === "today" || when === "next") && race.startListPublished && <Link key="start" href={`/starts/${race.raceId}`}>{links.startList}</Link>
    ].filter(Boolean);
    return <li key={race.raceId} className={styles.race}>
      <h3><Link href={raceHubPath(race.shortCode)}>{race.eventName}</Link></h3>
      <p className={styles.raceMeta}><span>{meta}</span>{shown.length > 0 && <span className={styles.raceLinks}>{shown}</span>}</p>
    </li>;
  };
  return <section className={yellow ? `${styles.now} ${styles.yellow}` : `${styles.now} ${styles.calm}`} aria-labelledby="nu-rubrik"
    data-testid="home-now" data-kind={now.kind}>
    <h2 id="nu-rubrik" className={styles.nowLabel}>{yellow && <span aria-hidden="true">● </span>}{label}{yellow && <> · {date(today)}</>}</h2>
    {now.kind === "next" ? <>
      {now.upcoming.length > 0 && <ul className={styles.races}>{now.upcoming.map(race => item(race, "next"))}</ul>}
      {now.latest && <>
        <h2 className={`${styles.nowLabel} ${styles.second}`}>{text.latestTitle}</h2>
        <ul className={styles.races}>{item(now.latest, "latest")}</ul>
      </>}
    </> : <ul className={styles.races}>{now.races.map(race => item(race, now.kind))}</ul>}
    <p className={styles.nowFoot}>
      {now.kind === "now" && now.later ? <Link className={styles.later} href={raceHubPath(now.later.shortCode)}>
        {now.evening ? text.tonight : text.laterToday}: {now.later.eventName}{now.later.firstStartTime ? ` ${time(now.later.firstStartTime)}` : ""}</Link>
        : now.kind !== "next" && now.more > 0 ? <Link className={styles.later} href="/?visa=alla#pagar">{text.moreToday(now.more)}</Link> : <span />}
      <Link href="/?visa=alla">{text.allRaces}</Link>
    </p>
  </section>;
}
