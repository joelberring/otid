"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { raceTabsEn } from "../../i18n/race-tabs-en";
import { raceTabsSv } from "../../i18n/race-tabs-sv";
import { activeRaceNavKey, modeForPage, raceNavigation, raceNavPlacement, type RaceMode, type RaceNavItem } from "../../lib/race-tabs";
import { useLanguage, useTexts } from "../language-provider";
import { AccountMenu } from "../account-menu";
import { HelpButton } from "../help/help-panel";
import { AppIcon, BackIcon } from "./app-icons";
import { readMode, useRaceNav } from "./race-nav";
import { RACE_ICONS, RaceNarrowBar, RaceSheet } from "./race-sheet";
import styles from "./race-tab-bar.module.css";

const MODES: readonly RaceMode[] = ["PREPARE", "RACE_DAY"];

/** Följer en rad: i arbetsytan byts delen utan omladdning, och osparat stoppar som när man byter del i sidopanelen. */
function useFollow() {
  const nav = useRaceNav();
  return (item: RaceNavItem, event: React.MouseEvent<HTMLAnchorElement>) => {
    const workspace = nav?.workspace.current;
    if (!workspace) return;
    if (item.section) { event.preventDefault(); workspace.navigate(item.section); return; }
    if (!workspace.mayLeave()) event.preventDefault();
  };
}

/** Växeln Förbereda | Tävlingsdag (bara telefonbredd). */
export function RaceModeSwitch({ inline = false }: { inline?: boolean }) {
  const text = useTexts(raceTabsSv, raceTabsEn);
  const nav = useRaceNav();
  if (!nav) return null;
  return <div className={`${styles.modeSwitch}${inline ? ` ${styles.modeSwitchInline}` : ""}`} role="group" aria-label={text.mode} data-testid="race-mode-switch">
    {MODES.map(mode => <button key={mode} type="button" aria-pressed={nav.mode === mode} data-mode={mode}
      onClick={() => nav.setMode(mode)}>{text.modes[mode]}</button>)}
  </div>;
}

/**
 * Telefonens sidhuvud inne i arrangemanget (steg F7, skisserna C07–C08): 48 px med «‹» till Mitt O-Tid, arrangemangets namn,
 * Hjälp och kontot, i arbetsytan och på arrangemangets egna sidor (som också har växeln under). På datorn står samma saker i
 * arbetsytans stegspalt. Osparat i arbetsytan stoppar vägen ut som stegen.
 */
export function RaceTopBar() {
  const text = useTexts(raceTabsSv, raceTabsEn);
  const language = useLanguage();
  const nav = useRaceNav();
  const pathname = usePathname() ?? "";
  if (!nav) return null;
  const placement = raceNavPlacement(pathname);
  if (placement !== "page" && placement !== "workspace") return null;
  const mayLeave = () => nav.workspace.current?.mayLeave() ?? true;
  return <div className={styles.top} data-race-top data-testid="race-top">
    <header className={styles.topRow}>
      <Link className={styles.back} href="/organizer" aria-label={text.backLabel} title={text.backLabel}
        onClick={event => { if (!mayLeave()) event.preventDefault(); }}><BackIcon /></Link>
      <h2 className={styles.topName}>{nav.context.eventName}</h2>
      <div className={styles.topTools}>
        <HelpButton view={nav.section ?? "EVENTS"} compact />
        <AccountMenu place="top" language={language} mayLeave={mayLeave} />
      </div>
    </header>
    {placement === "page" && <RaceModeSwitch />}
  </div>;
}

/**
 * Raden nertill inne i arrangemanget i telefonbredd (ersätter flikraden Hem, Kartor …): flikarna för läget och Mer, eller på
 * speakern den smala raden. Ingenting här ger behörighet; listan följer rollen och servern prövar varje anrop.
 */
export function RaceTabBar() {
  const text = useTexts(raceTabsSv, raceTabsEn);
  const nav = useRaceNav();
  const pathname = usePathname() ?? "";
  const follow = useFollow();
  const [moreOpen, setMoreOpen] = useState(false);
  const active = nav ? activeRaceNavKey(pathname, nav.section) : undefined;
  const first = useRef(true);
  // Översynen 2026-11-29 (B12): när man går till en sida som hör till det andra läget byts läget (valet går att ändra igen). Arbetsytan
  // utan vald del (`?del=`) öppnar Banor; i telefonen på tävlingsdagen öppnas i stället tävlingsdagens första del (Sekretariat), så att
  // växeln, flikraden och innehållet stämmer.
  useEffect(() => {
    if (!nav || !active) return;
    const initial = first.current;
    first.current = false;
    if (initial && raceNavPlacement(pathname) === "workspace" && !new URLSearchParams(window.location.search).get("del")) {
      const raceDay = raceNavigation(nav.context, "RACE_DAY").tabs.find(item => item.section)?.section;
      // Läget läses ur lagringen: vid omladdning är `nav.mode` under hydreringen ännu det automatiska, och ett valt Förbereda ska hålla.
      if ((readMode(nav.context.raceId) ?? nav.mode) === "RACE_DAY" && raceDay && active !== activeRaceNavKey(pathname, raceDay) && window.matchMedia("(max-width: 640px)").matches) {
        nav.workspace.current?.navigate(raceDay);
      }
      return;
    }
    const page = modeForPage(nav.context, nav.mode, active);
    if (page !== nav.mode) nav.setMode(page);
  }, [active]);
  if (!nav) return null;
  const placement = raceNavPlacement(pathname);
  if (placement === "none") return null;
  const { tabs, more, all } = raceNavigation(nav.context, nav.mode);
  if (placement === "narrow") {
    const current = all.find(item => item.key === active);
    // Byt funktion: samma val som raden, lägets flikar först.
    return current ? <RaceNarrowBar current={current} items={[...tabs, ...more]} onSelect={follow} /> : null;
  }
  const moreActive = more.some(item => item.key === active);
  const workspace = placement === "workspace";
  return <>
    <nav className={styles.bar} aria-label={text.label} data-race-tabs data-testid="race-tabs" data-mode={nav.mode}>
      {tabs.map(item => <Link key={item.key} className={styles.tab} href={item.href} data-tab={item.key} prefetch={false}
        aria-current={item.key === active ? "page" : undefined} onClick={event => follow(item, event)}>
        <AppIcon name={RACE_ICONS[item.key]} /><span>{text.tabs[item.label]}</span></Link>)}
      <button type="button" className={styles.tab} data-tab="more" data-active={moreActive || undefined} aria-haspopup="dialog"
        aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}>
        <AppIcon name="more" /><span>{text.more}</span></button>
    </nav>
    <RaceSheet open={moreOpen} onClose={() => setMoreOpen(false)} title={text.moreTitle} items={more} active={active} onSelect={follow}
      testId="race-more" footer={workspace ? <button type="button" className={styles.sheetButton}
        onClick={() => { setMoreOpen(false); nav.workspace.current?.refresh(); }}>{text.refresh}</button> : null} />
  </>;
}
