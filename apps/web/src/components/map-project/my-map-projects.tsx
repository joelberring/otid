"use client";

import { useMapProjectFailure } from "./use-map-project-failure";
import { useEffect, useMemo, useState } from "react";
import { mapProjectEn } from "../../i18n/map-project-en";
import { useTexts } from "../language-provider";
import Link from "next/link";
import type { MapProjectList, MapProjectSummary } from "@o-tid/contracts";
import { mapBankEn } from "../../i18n/map-bank-en";
import { mapBankSv } from "../../i18n/map-bank-sv";
import { mapProjectSv } from "../../i18n/map-project-sv";
import { clubRequest } from "../../lib/club-request";
import { mapProjectsBase } from "../../lib/map-project-client";
import { LinkButton, ListRow, Notice, RowList, SearchField, Thumb } from "../ui";
import { MapTiles, useUsedText } from "../organizer-hub/hub-parts";
import { recentProjects } from "../../lib/hub-rows";
import { MyMapStatsSection } from "./map-stats-sections";
import hub from "../organizer-hub/hub.module.css";
import styles from "./map-project.module.css";


const SHOW_CLOSED_KEY = "otid.mapProjects.showClosed";

/** Valet «Visa avslutade» minns webbläsaren; ett fel i lagringen (privat läge, spärrad) ger bara förvalet. */
function readShowClosed(): boolean {
  try { return window.localStorage.getItem(SHOW_CLOSED_KEY) === "1"; } catch { return false; }
}
function writeShowClosed(value: boolean): void {
  try { window.localStorage.setItem(SHOW_CLOSED_KEY, value ? "1" : "0"); } catch { /* valet gäller då bara tills sidan laddas om */ }
}

/** Filnamnet utan ändelse, för att se om det säger något mer än projektets namn. */
const stem = (fileName: string) => fileName.replace(/\.[A-Za-z0-9]{2,5}$/, "").trim().toLocaleLowerCase("sv");
const OWN = "eget";
const PAGE = 60;

/**
 * ADR-0219: kontots kartprojekt (som medlem, eller som administratör i projektets klubb). Steg F4 (skisserna B03, B04): «Kartor»
 * med sök, Klubb (när projekten hör till fler än ett sammanhang), «Visa avslutade» och Publik kartbank; på datorn ett rutnät med
 * bildrutor, i telefonen täta rader (F2). «Ny karta» är en egen sida; statistiken står hopfälld sist.
 */
export function MyMapProjects() {
  const failure = useMapProjectFailure();
  const mapProjectText = useTexts(mapProjectSv, mapProjectEn);
  const text = useTexts(mapProjectSv.list, mapProjectEn.list);
  const mapBank = useTexts(mapBankSv, mapBankEn);
  const used = useUsedText();
  const [list, setList] = useState<MapProjectList>();
  const [problem, setProblem] = useState("");
  const [showClosed, setShowClosed] = useState(false);
  const [query, setQuery] = useState("");
  const [club, setClub] = useState("");
  const [shownCount, setShownCount] = useState(PAGE);
  useEffect(() => { setShowClosed(readShowClosed()); }, []);
  const closedCount = list?.projects.filter(project => project.status === "CLOSED").length ?? 0;
  const contexts = useMemo(() => [...new Set((list?.projects ?? []).map(project => project.club?.name ?? OWN))], [list]);
  // Samma ordning som Hem «Senaste kartorna» (`recentProjects`): öppna före avslutade, senast använt först.
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("sv");
    return recentProjects(list?.projects ?? [], Infinity).filter(project => (showClosed || project.status === "OPEN")
      && (!club || (project.club?.name ?? OWN) === club)
      && (!needle || [project.name, project.club?.name ?? "", project.base.fileName].some(value => value.toLocaleLowerCase("sv").includes(needle))));
  }, [list, showClosed, query, club]);
  const toggleClosed = () => { setShowClosed(!showClosed); writeShowClosed(!showClosed); };
  useEffect(() => {
    void clubRequest(mapProjectsBase).then(result => {
      if (result.status === 200) setList(result.json as MapProjectList);
      else setProblem(failure(result.status));
    });
  }, []);
  const meta = (project: MapProjectSummary) => [project.club?.name ?? text.own, used(project.lastActiveAt),
    project.changedObjects > 0 ? text.changed(project.changedObjects) : "",
    project.role === "OWNER" ? "" : mapProjectText.roles[project.role],
    project.status === "CLOSED" ? text.closed : "",
    project.base.fileName && stem(project.base.fileName) !== project.name.trim().toLocaleLowerCase("sv") ? project.base.fileName : ""
  ].filter(Boolean).join(" · ");
  const page = shown.slice(0, shownCount);
  // Steg F5: bildkolumnen bara när någon rad har en bild (docs/form.md); rader utan bild behåller platsen tom.
  const pictures = page.some(project => project.pictureUrl);
  const open = list?.projects.filter(project => project.status === "OPEN").length ?? 0;
  return <main className={hub.page}>
    <header className={`${hub.head} ${hub.phoneHidden}`}>
      <div><h1 className={hub.title}>{text.title}</h1>{list && <p className={hub.lead}>{text.lead(open)}</p>}</div>
      <LinkButton variant="primary" className={hub.wideFlex} href="/organizer/map-projects/ny" data-testid="map-projects-new">{text.newProject}</LinkButton>
    </header>
    {problem && <Notice tone="error" role="alert">{problem}</Notice>}
    {list && <div className={hub.filters}>
      {list.projects.length > 0 && <SearchField label={text.search} placeholder={text.searchPlaceholder} value={query} maxLength={120}
        onChange={event => setQuery(event.target.value)} data-testid="map-projects-search" />}
      {/* I telefonen står «Ny karta» bredvid sökningen (skissen B04). */}
      <LinkButton variant="primary" className={hub.narrowFlex} href="/organizer/map-projects/ny">{text.newProject}</LinkButton>
      {contexts.length > 1 && <label className={`${hub.filterSelect} ${hub.wideFlex}`}><span className="visually-hidden">{text.club}</span>
        <select value={club} onChange={event => setClub(event.target.value)} data-testid="map-projects-club">
          <option value="">{`${text.club}: ${text.allClubs}`}</option>
          {contexts.map(value => <option key={value} value={value}>{`${text.club}: ${value === OWN ? text.own : value}`}</option>)}
        </select></label>}
      <span className={hub.filterLinks}>
        {(closedCount > 0 || showClosed) && <button type="button" className={hub.textLink} aria-pressed={showClosed} onClick={toggleClosed}
          data-testid="map-projects-toggle-closed">{showClosed ? text.hideClosed : text.showClosed(closedCount)}</button>}
        <Link className={hub.textLink} href="/kartbank" data-testid="map-projects-map-bank">{mapBank.navLinkFull}</Link>
      </span>
    </div>}
    {list && list.projects.length === 0 && <p className={hub.muted}>{text.empty}</p>}
    {list && list.projects.length > 0 && shown.length === 0 && <p className={hub.muted} role="status">{query.trim() ? text.noMatch : text.noActive}</p>}
    {page.length > 0 && <>
      <div className={styles.gridOnly}><MapTiles projects={page} testId="map-projects-grid" meta={meta} /></div>
      <div className={styles.rowsOnly}><RowList testId="map-projects" label={text.title}>
        {page.map(project => <ListRow key={project.projectId} href={`/organizer/map-projects/${project.projectId}`} title={project.name}
          meta={meta(project)} testId="map-project-row"
          thumb={pictures ? project.pictureUrl ? <Thumb src={project.pictureUrl} alt="" /> : null : undefined} />)}
      </RowList></div>
    </>}
    {shown.length > shownCount && <p className={hub.small}><button type="button" className={hub.textLink}
      onClick={() => setShownCount(count => count + PAGE)}>{text.showMore(shown.length - shownCount)}</button></p>}
    {!problem && <details className={hub.more} data-testid="map-projects-stats">
      <summary>{text.statsTitle}</summary>
      <div><MyMapStatsSection /></div>
    </details>}
  </main>;
}

