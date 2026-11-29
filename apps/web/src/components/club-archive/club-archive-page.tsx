"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clubArchiveEn } from "../../i18n/club-archive-en";
import { clubAffiliationEn } from "../../i18n/club-space-en";
import { useTexts } from "../language-provider";
import Link from "next/link";
import type { ClubArchiveList, ClubView } from "@o-tid/contracts";
import { clubArchiveSv } from "../../i18n/club-archive-sv";
import type { HelpView } from "../../i18n/help-sv";
import { clubBase, clubRequest } from "../../lib/club-request";
import { Button, LinkButton, Notice, Section, Tabs, panelId, tabId } from "../ui";
import { pictureEn } from "../../i18n/picture-en";
import { pictureSv } from "../../i18n/picture-sv";
import { PictureEditor } from "../picture/picture-editor";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { ClubSide } from "./club-side";
import { ArchiveList } from "./archive-list";
import { ClubImportPanel } from "./club-import-panel";
import { ClubMapsPanel } from "./club-maps-panel";
import { ClubDevicesPanel } from "./club-devices-panel";
import { PlanningPanel } from "../club-planning/planning-panel";
import { ClubMembersPanel } from "./club-members-panel";
import { useArchiveChecks } from "./use-archive-checks";
import { ClubSpacePanel, type ClubSpaceFocus } from "../club-affiliation/club-space-panel";
import { ClubStartCard, type ClubStartTarget } from "./club-start-card";
import { ClubStorageNotice, ClubStorageSection } from "./club-storage";
import { clubAffiliationSv } from "../../i18n/club-affiliation-sv";
import { useShellHelp } from "../app-tabs/shell-help";
import { NewsEditor } from "../news/news-editor";
import styles from "./club-archive.module.css";

type Tab = "trainings" | "news" | "planning" | "maps" | "members" | "devices" | "club" | "import";
const TABS: readonly Tab[] = ["trainings", "news", "planning", "maps", "members", "devices", "club", "import"];
/** Steg F4 (skisserna B09, B10): Enheter, Klubben och Import ligger under «Mer». */
const MORE: readonly Tab[] = ["devices", "club", "import"];
const TAB_HELP: Record<Tab, HelpView> = { trainings: "ARCHIVE_TRAININGS", news: "ARCHIVE_NEWS", planning: "ARCHIVE_PLANNING", maps: "ARCHIVE_MAPS", members: "ARCHIVE_MEMBERS", devices: "ARCHIVE_MEMBERS", club: "ARCHIVE_CLUB",
  import: "ARCHIVE_IMPORT" };

function initialTab(): Tab {
  if (typeof window === "undefined") return "trainings";
  const hash = window.location.hash.slice(1);
  return (TABS as readonly string[]).includes(hash) ? hash as Tab : "trainings";
}

/**
 * ADR-0194: klubbarkivet (`/organizer/clubs/[clubId]`). Flikarna Träningar (sök och filter), Nyheter (ADR-0230), Kartor (versioner, rättigheter,
 * slå ihop och dela, ny version), Medlemmar och Import (nyckeln och kommandot). Aldrig publikt; behörigheten avgörs av API:et.
 */
export function ClubArchivePage({ clubId }: { clubId: string }) {
  const text = useTexts(clubArchiveSv, clubArchiveEn);
  const clubAffiliationText = useTexts(clubAffiliationSv, clubAffiliationEn);
  const hub = useTexts(hubSv, hubEn);
  const pictureText = useTexts(pictureSv, pictureEn);
  const [list, setList] = useState<ClubArchiveList>();
  const [club, setClub] = useState<ClubView>();
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>("trainings");
  const [focus, setFocus] = useState<ClubSpaceFocus>();
  const tabs = useRef<HTMLDivElement>(null);
  // Skalets Hjälp (steg F1): flikens artiklar först.
  useShellHelp([TAB_HELP[tab], "ARCHIVE_TRAININGS"]);
  useEffect(() => {
    setTab(initialTab());
    // Länkar till en annan flik på samma sida (#members, #planning …) byter flik utan att sidan laddas om.
    const follow = () => setTab(initialTab());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  const load = useCallback(async () => {
    const [archive, view] = await Promise.all([clubRequest(`${clubBase(clubId)}/archive`), clubRequest(clubBase(clubId))]);
    if (archive.status !== 200 || view.status !== 200) { setFailed(true); return; }
    setFailed(false);
    setList(archive.json as ClubArchiveList);
    setClub(view.json as ClubView);
  }, [clubId]);
  useEffect(() => { void load(); }, [load]);

  const choose = (next: Tab) => {
    setTab(next);
    try { window.history.replaceState(null, "", `#${next}`); } catch { /* adressen är bara en bekvämlighet */ }
  };
  /** Kom igång: en flik, eller en ruta under Klubben (kopplingen eller Vem ser vad), som rullas fram när den är hämtad. */
  const go = (target: ClubStartTarget) => {
    if (target === "eventor" || target === "access") {
      choose("club");
      setFocus(current => ({ target, seq: (current?.seq ?? 0) + 1 }));
      return;
    }
    choose(target);
    tabs.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const admin = club ? club.viewer.role === "OWNER" || club.viewer.role === "ADMIN" : false;
  // ADR-0221: planeringen är för ledare, administratörer och ägare.
  const leader = admin || club?.viewer.role === "LEADER";
  // ADR-0196: kartornas kontroll och bilderna ritas i bakgrunden när en medlem som får se arkivet och hämta kartfilerna
  // (kartbanken) har arkivet öppet (ändrat 2026-11-07; förut bara administratörer).
  const checks = useArchiveChecks(clubId, list, admin || Boolean(list?.viewer.access.archive && list.viewer.access.mapBank), load);
  const usage = useMemo(() => club ? text.usageShort(club.usage.maps, club.usage.entries) : "", [club, text]);

  if (failed) return <main className={styles.page}><p className={styles.kicker}><Link href="/organizer/clubs">{hub.clubsTitle}</Link></p>
    <Notice tone="error" role="alert">{text.loadFailed}</Notice></main>;
  if (!list || !club) return <main className={styles.page}><p role="status">{text.loading}</p></main>;
  const shownTabs = TABS.filter(name => (admin || name !== "club") && (leader || name !== "planning"));
  const moreTabs = shownTabs.filter(name => MORE.includes(name));
  const activeTab = MORE.includes(tab) ? "more" : tab;
  return <main className={styles.page}>
    <p className={styles.kicker}><Link href="/organizer/clubs">{hub.clubsTitle}</Link> · {list.clubName}</p>
    <header className={styles.header}>
      {/* Steg F5: klubbens bild bredvid namnet (skisserna B09, B10); utan bild ingen ruta. */}
      {club.pictureUrl && <img className={styles.clubPicture} src={club.pictureUrl} alt={pictureText.alt(list.clubName)} data-testid="club-picture" />}
      <div className={styles.headBody}>
        <h1>{list.clubName}</h1>
        {/* ADR-0209 beslut D: en klubbyta utan Eventor-nyckel är inte bevisad. */}
        <p className={styles.usage}><span data-testid="club-usage">{usage}</span> · <span data-testid="club-eventor-badge">{club.eventorClub
          ? clubAffiliationText.space.linkedBadge(club.eventorClub) : clubAffiliationText.space.unlinked}</span></p>
      </div>
      {leader && <LinkButton variant="primary" className={styles.newTraining} href="/organizer/arrangemang/nytt">{hub.newTraining}</LinkButton>}
    </header>
    <ClubStartCard club={club} clubName={list.clubName} onGo={go} />
    {/* PLAN.md steg M7: beskedet vid 80 % för ledare och uppåt; själva lagringen står under Klubben (steg F2). */}
    {club.storage && <ClubStorageNotice storage={club.storage} />}
    {/* Översynen 2026-11-17: flikarna rullar i telefonen och visar med toning och pil att raden fortsätter (som arbetsytans steg). */}
    <div ref={tabs} className={styles.tabsWrap}>
      <Tabs label={text.title} active={activeTab} tabs={[...shownTabs.filter(name => !MORE.includes(name)).map(name => ({ id: name as Tab | "more",
        label: text.tabs[name] })), { id: "more", label: <>{hub.more} <span aria-hidden="true">▾</span></> }]}
        onChange={name => { setFocus(undefined); choose(name === "more" ? (MORE.includes(tab) ? tab : moreTabs[0] ?? "devices") : name); }} />
      {activeTab === "more" && <div className={styles.moreTabs} role="group" aria-label={hub.more}>
        {moreTabs.map(name => <Button key={name} variant={name === tab ? "selected" : undefined} aria-pressed={name === tab}
          onClick={() => choose(name)}>{text.tabs[name]}</Button>)}</div>}
    </div>
    <div className={styles.tabBody}>
    <div role="tabpanel" id={panelId(activeTab)} aria-labelledby={tabId(activeTab)}>
      {tab === "trainings" && (list.viewer.access.archive ? <ArchiveList clubId={clubId} list={list} admin={admin} />
        : <Notice role="status">{clubAffiliationText.space.archiveClosed}</Notice>)}
      {/* ADR-0230: klubbens nyheter; medlemmar läser, ledare och uppåt skriver. */}
      {tab === "news" && <NewsEditor base={`${clubBase(clubId)}/news`} scope="club" />}
      {tab === "planning" && leader && <PlanningPanel clubId={clubId} />}
      {tab === "maps" && (list.viewer.access.archive ? <ClubMapsPanel clubId={clubId} maps={list.maps} admin={admin} mapBank={list.viewer.access.mapBank}
        onChanged={load} checks={checks} /> : <Notice role="status">{clubAffiliationText.space.archiveClosed}</Notice>)}
      {tab === "members" && <ClubMembersPanel club={club} onChanged={load} />}
      {tab === "devices" && <ClubDevicesPanel clubId={clubId} />}
      {tab === "club" && admin && <Section id="klubbens-bild" title={pictureText.title.club} help={pictureText.help.club}>
        <PictureEditor kind="club" endpoint={`${clubBase(clubId)}/picture`} name={list.clubName} onChanged={() => void load()} /></Section>}
      {tab === "club" && admin && club.storage && <ClubStorageSection storage={club.storage} />}
      {tab === "club" && admin && <ClubSpacePanel clubId={clubId} clubName={list.clubName} focus={focus} onInvite={() => choose("members")}
        onChanged={load} />}
      {tab === "import" && <ClubImportPanel club={club} onChanged={load} />}
    </div>
    {tab === "trainings" && <ClubSide clubId={clubId} maps={list.maps} onMaps={() => choose("maps")} />}
    </div>
  </main>;
}
