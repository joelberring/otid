"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import styles from "./shell.module.css";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { raceAdministratorSv } from "../../i18n/race-administrator-sv";
import { raceWorkspaceNavigationSv } from "../../i18n/race-workspace-navigation-sv";
import { raceTypeEn, raceWorkspaceNavigationEn, shellEn } from "../../i18n/workspace-en";
import { useLanguage, useTexts } from "../language-provider";
import { checklistFacts, inForest, sectionStatus, type SectionFacts } from "../../lib/section-status";
import type { Section } from "../../lib/race-sections";
import { humanDate } from "../../lib/human-date";
import { appPlatform } from "../../lib/app-links";
import { courseSettingPath } from "./race-data";
import type { Workspace } from "./workspace-state";
import { HelpButton } from "../help/help-panel";
import { AccountMenu } from "../account-menu";
import { shownRaceName } from "@o-tid/domain";
import type { MobileExercise } from "../../lib/mobile-exercise";

/**
 * Banläggningen som eget mål (ägaren 2026-11-03: "lite gömd"): för den som har banläggningens behörighet på tävlingen, i alla
 * tävlingstyper (också fest och rogaining; editorn förklarar vad som skiljer). Samma flik; osparat stoppar som stegen.
 */
export function courseSettingLink(ws: Workspace, navigationText: typeof raceWorkspaceNavigationEn = raceWorkspaceNavigationSv)
  : { href: string; label: string; status: string } | undefined {
  const level = ws.courseSetting;
  if (!level || !ws.data) return undefined;
  return { href: `/admin/${ws.raceId}/${courseSettingPath(level)}`, label: level === "MAP" ? navigationText.mapErrors : navigationText.courseSetting,
    status: navigationText.courseSettingStatus[level] };
}

/** Översynen 2026-11-17: "Övning i mobilen" och dess rad: vad som finns, eller vilken övning som är på. */
function exerciseStatus(exercise: MobileExercise, navigationText: typeof raceWorkspaceNavigationEn): string {
  return exercise.target === "LEADER" && exercise.mode ? navigationText.mobileExerciseOn(exercise.mode) : navigationText.mobileExerciseSetup;
}

/** Läget som stegen och tävlingsdagens definitionsruta visar (avlästa, kvar i skogen, okända brickor …). */
export function workspaceFacts(ws: Workspace): SectionFacts | undefined {
  const { courseList, data, forestData, unknownReadoutCandidate } = ws;
  if (!data) return undefined;
  return checklistFacts(data, {
    courseCount: courseList && courseList.snapshotVersion >= data.snapshotVersion ? courseList.courses.length : undefined,
    inForest: forestData ? inForest(forestData.entries, forestData).length : undefined,
    unknownCards: unknownReadoutCandidate?.readouts.length
  });
}

/** «Steg 3 av 7» över stegets rubrik; Personer och Inställningar ligger utanför banan och har inget nummer. */
export function useStepPlace(ws: Workspace): { eyebrow?: string | undefined; next?: Section | undefined } {
  const text = useTexts(raceWorkspaceNavigationSv, raceWorkspaceNavigationEn);
  const index = ws.profile.course.findIndex(row => row.id === ws.section.id);
  if (index < 0 || ws.profile.course.length < 2) return {};
  return { eyebrow: text.stepOf(index + 1, ws.profile.course.length), next: ws.profile.course[index + 1] };
}

/** Stegets första innehåll bär stegets huvud (rubriken i sidans storlek med «Steg 1 av 7»); övriga är vanliga avsnitt. */
export function leadsStep(ws: Workspace, panel: Section["panels"][number]): boolean {
  return ws.section.panels[0] === panel;
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * Steg F7 (docs/form.md, skal 2): i arbetsytan ersätter stegen menyn. Överst «‹ Mitt O-Tid», arrangemangets namn och datum; sedan
 * banan med starttriangel, en ring per steg (klar fylld lila, nu en kraftig lila ring, kvar en tunn grå ring; status i ord) och
 * målets dubbelring; under banan verktygen (banläggningen, avläsningen och speakern i egen flik, Personer, Inställningar); nederst
 * Hjälp, Uppdatera och kontot. Bara på datorn: i telefonen tar sidhuvudet och tävlingsraden över (race-tab-bar).
 */
export function Sidebar({ ws, exercise }: { ws: Workspace; exercise?: MobileExercise | undefined }) {
  const typeText = useTexts(raceTypeSv, raceTypeEn);
  const language = useLanguage();
  const navigationText = useTexts(raceWorkspaceNavigationSv, raceWorkspaceNavigationEn);
  const text = useTexts({ refreshOverview: raceAdministratorSv.refreshOverview }, shellEn);
  const { data, functionary, mayLeave, navigateStep, profile, raceId, refresh, saving, section: active } = ws;
  const courseSetting = courseSettingLink(ws, navigationText);
  const current = workspaceFacts(ws);
  const activeButton = useRef<HTMLButtonElement | null>(null);
  // En låg skärm: stegspalten rullar till steget man står i.
  useEffect(() => { activeButton.current?.scrollIntoView?.({ block: "nearest" }); }, [active.id]);
  if (!data || !current) return null;
  // PR #2: Mastermind med kontroller i en träning, bredvid övningen i mobilen (samma val som under Mer i tävlingsraden).
  const mastermind = data.raceType === "TRAINING";
  const guard = (event: React.MouseEvent<HTMLAnchorElement>) => { if (!mayLeave()) event.preventDefault(); };
  // ADR-0227 tillägg 2026-12-01: appen har ingen ny flik (länken öppnas i samma vy), så där gäller samma prov som för andra länkar.
  const appGuard = (event: React.MouseEvent<HTMLAnchorElement>) => { if (appPlatform()) guard(event); };
  const course = profile.course;
  const doneUntil = (index: number) => course.slice(0, index + 1).every(row => sectionStatus(row, current, data.raceType, language).tone === "DONE");
  const item = (row: Section, index?: number) => {
    const status = sectionStatus(row, current, data.raceType, language);
    const statusId = `section-${raceId}-${row.id}`;
    const selected = row.id === active.id;
    const tool = index === undefined;
    return <li key={row.id} className={tool ? styles.toolItem : undefined}
      data-line={!tool && index !== undefined && doneUntil(index) ? "done" : undefined}>
      <button type="button" ref={selected ? activeButton : undefined} aria-label={typeText.sections[row.label]} aria-describedby={statusId}
        aria-current={selected ? "step" : undefined} data-tone={status.tone} onClick={() => navigateStep(row.id)}>
        {!tool && <span className={styles.control} aria-hidden="true" />}
        <span className={styles.name} aria-hidden="true">{typeText.sections[row.label]}</span>
        <span className={styles.status} id={statusId}>
          {status.tone === "ATTENTION" && <span className={styles.mark} aria-hidden="true">▲</span>}{status.text}
        </span>
      </button>
    </li>;
  };
  const tool = (key: string, href: string, label: string, status: string | undefined, extra: Record<string, string> = {}, newTab = false) =>
    <li key={key} className={styles.toolItem}>
      <a className={styles.navLink} href={href} {...extra} aria-describedby={status ? `section-${raceId}-${key}` : undefined}
        {...(newTab ? { target: "_blank", rel: "noopener" } : {})} onClick={newTab ? appGuard : guard}>
        <span className={styles.name}>{label}{newTab && <span className={styles.hidden}> ({typeText.newTab})</span>}</span>
        {status && <span className={styles.status} id={`section-${raceId}-${key}`}>{status}</span>}
      </a></li>;
  const name = shownRaceName(data.eventName, data.raceName);
  return <aside className={styles.sidebar}>
    <Link className={styles.back} href="/organizer" prefetch={false} onClick={guard}>‹ {navigationText.backToEvents}</Link>
    <div className={styles.race}>
      <h2>{data.eventName}</h2>
      <p>{name && <>{name} · </>}<time dateTime={data.raceDate}>{humanDate(data.raceDate, language === "en" ? "en" : "sv", today())}</time>
        {" · "}{typeText.types[data.raceType].name}
        {functionary && <> · <strong className={styles.role}>{typeText.functionary}</strong></>}</p>
    </div>
    <nav className={styles.steps} aria-label={typeText.navigation}>
      <ol className={styles.course}>
        {/* Starttriangeln och målets dubbelring är dekor, utan text; «Start» är steget med startlistan. */}
        <li className={styles.start} aria-hidden="true"><svg viewBox="0 0 20 18" width="18" height="16"><path d="M10 1.5 18.5 16.5H1.5Z" /></svg></li>
        {course.map((row, index) => item(row, index))}
        <li className={styles.finish} aria-hidden="true"><svg viewBox="0 0 22 22" width="20" height="20">
          <circle cx="11" cy="11" r="9.5" /><circle cx="11" cy="11" r="5.5" /></svg></li>
      </ol>
      <ol className={styles.tools}>
        {courseSetting && tool("course-setting", courseSetting.href, courseSetting.label, undefined, { "data-testid": "nav-course-setting" })}
        {/* Översynen 2026-11-17: övningarna i mobilen ställs in i banläggningen; raden leder dit (eller till ledaren). */}
        {exercise && tool("mobile-exercise", exercise.href, navigationText.mobileExercise, exerciseStatus(exercise, navigationText),
          { "data-testid": "nav-mobile-exercise", "data-target": exercise.target })}
        {mastermind && tool("mastermind", `/admin/${raceId}/mastermind`, navigationText.mastermind, navigationText.mastermindStatus,
          { "data-testid": "nav-mastermind" })}
        {tool("readout", `/admin/${raceId}/readout`, data.raceType === "PARTY" ? typeText.openPartyDesk : typeText.openReadout, undefined, {}, true)}
        {profile.features.speaker && tool("speaker", `/admin/${raceId}/speaker`, typeText.openSpeaker, undefined, {}, true)}
        {profile.people && item(profile.people)}
        {profile.settings && item(profile.settings)}
      </ol>
    </nav>
    <div className={styles.foot}>
      <div className={styles.footRow}>
        {/* PLAN.md steg 37: hjälpen för steget man står i. */}
        <HelpButton view={active.id} />
        <button type="button" className={styles.quiet} disabled={saving} onClick={() => void refresh()}>{text.refreshOverview}</button>
      </div>
      {/* Användartest 2026-11-12: samma kontomeny som på övriga sidor (namn, Mitt konto, Logga ut). */}
      <AccountMenu mayLeave={mayLeave} place="side" language={language} />
    </div>
  </aside>;
}
