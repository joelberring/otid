import { guestDemoHomeEn, guestDemoHomeSv } from "../../i18n/guest-demo";
import Link from "next/link";
import type { GroupSummary, MapProjectSummary } from "@o-tid/contracts";
import { homeSv } from "../../i18n/home-sv";
import { homeEn } from "../../i18n/public-en";
import { mapBankEn } from "../../i18n/map-bank-en";
import { mapBankSv } from "../../i18n/map-bank-sv";
import { startEn } from "../../i18n/start-en";
import { startSv } from "../../i18n/start-sv";
import type { Language } from "../../lib/language";
import type { JoinCodeProblem } from "../../lib/join-code";
import styles from "./home.module.css";

/** Högst så många per grupp på startsidan; resten under Visa alla. */
const SHOWN = 4;
const texts = (language: Language) => language === "en" ? homeEn : homeSv;

interface Item { readonly href: string; readonly name: string }
export interface Personal {
  readonly clubs: readonly { readonly clubId: string; readonly name: string }[];
  readonly groups: readonly Pick<GroupSummary, "groupId" | "name">[];
  readonly projects: readonly Pick<MapProjectSummary, "projectId" | "name">[];
}

function Group({ title, items, all, more }: { title: string; items: readonly Item[]; all: string; more: (count: number) => string }) {
  if (items.length === 0) return null;
  return <section className={styles.personalGroup}>
    <h3>{title}</h3>
    <ul>{items.slice(0, SHOWN).map(item => <li key={item.href}><Link href={item.href}>{item.name}</Link></li>)}</ul>
    {items.length > SHOWN && <Link href={all}>{more(items.length - SHOWN)}</Link>}
  </section>;
}

/** Den inloggades klubbar, grupper och kartprojekt (idéerna 2026-11-08). */
export function HomePersonal({ personal, language }: { personal: Personal; language: Language }) {
  const text = texts(language);
  const mapBankText = language === "en" ? mapBankEn : mapBankSv;
  return <section className={styles.personal} aria-labelledby="home-personal" data-testid="home-personal">
    <h2 id="home-personal">{text.personalTitle}</h2>
    <div className={styles.personalGroups}>
      <section className={styles.personalGroup}>
        <h3>{text.myRaces}</h3>
        <Link href="/organizer">{text.showAll}</Link>
        <Link href="/kartbank">{mapBankText.navLinkFull}</Link>
      </section>
      <Group title={text.clubs} items={personal.clubs.map(club => ({ href: `/organizer/clubs/${club.clubId}`, name: club.name }))} all="/organizer"
        more={text.more} />
      <Group title={text.groups} items={personal.groups.map(group => ({ href: `/organizer/groups/${group.groupId}`, name: group.name }))}
        all="/organizer" more={text.more} />
      <Group title={text.projects} items={personal.projects.map(project => ({ href: `/organizer/map-projects/${project.projectId}`, name: project.name }))}
        all="/organizer/map-projects" more={text.more} />
    </div>
  </section>;
}

/**
 * Översynen av startsidan 2026-11-17: "Har du en kod?" överst, men bara i appen (CSS:en, `data-otid-app`) och med ett besked
 * (`problem`) eller `/#kod` också på webben. Formuläret skickas till `/kod` (GET, fungerar utan
 * JavaScript), som leder till tävlingen, festen eller gruppen eller tillbaka hit med beskedet (`problem`). Tangentbordet i
 * mobilen: inga versaler eller rättningar, vanliga tecken (koderna är a–z, 0–9 och bindestreck, och en länk ska gå att klistra in).
 */
export function JoinCode({ language, problem, className }: { language: Language; problem?: JoinCodeProblem | undefined; className?: string | undefined }) {
  const text = texts(language);
  return <section className={[styles.join, problem && styles.joinShown, className].filter(Boolean).join(" ")} id="kod" aria-labelledby="kod-rubrik"
    data-testid="home-join">
    <h2 id="kod-rubrik">{text.joinTitle}</h2>
    <p id="kod-hjalp">{text.joinHelp}</p>
    <form action="/kod" method="get" className={styles.joinForm}>
      <label>{text.joinLabel}<input name="kod" type="text" required maxLength={300} placeholder={text.joinPlaceholder} autoComplete="off"
        autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="text" enterKeyHint="go"
        aria-describedby={problem ? "kod-hjalp kod-besked" : "kod-hjalp"} aria-invalid={problem === "missing" || undefined} /></label>
      <button className="primary" type="submit">{text.join}</button>
    </form>
    {problem && <p id="kod-besked" role="alert" className={styles.joinProblem}>{problem === "busy" ? text.joinBusy : text.joinMissing}</p>}
  </section>;
}

/**
 * Mer (steg F9): en rad sist på förstasidan med Publik kartbank, Om O-Tid, filmerna (när adresserna är satta), demotävlingen och
 * «Prova arbetsytan» (demoläget del 2: bara utan inloggning och med `OTID_GUEST_DEMO=1`, med beskedet efter ett försök).
 */
export function HomeMore({ language, demo, guest, films }: { language: Language; demo?: string | undefined;
  guest?: { message?: "busy" | "failed" | undefined } | undefined; films: readonly { href: string; label: string }[] }) {
  const text = texts(language);
  const start = language === "en" ? startEn : startSv;
  const guestText = language === "en" ? guestDemoHomeEn : guestDemoHomeSv;
  return <section className={styles.more} aria-labelledby="mer-rubrik" data-testid="home-more">
    <h2 id="mer-rubrik" className="visually-hidden">{start.moreTitle}</h2>
    <p className={styles.moreLinks}>
      <Link href="/kartbank">{start.mapBank}</Link>
      <Link href="/om">{start.about}</Link>
      {films.map(film => <a key={film.href} href={film.href} data-testid="home-film">{film.label}</a>)}
      {demo && <Link href={demo} data-testid="home-demo" title={text.demoHelp}>{text.demo}</Link>}
    </p>
    {guest && <form className={styles.guest} action="/api/demo/guest" method="post" data-testid="home-guest-demo">
      {guest.message && <p role="alert" className={styles.demoProblem}>{guest.message === "busy" ? guestText.busy : guestText.failed}</p>}
      <button type="submit">{guestText.button}</button> <span>{guestText.explanation}</span>
    </form>}
  </section>;
}
