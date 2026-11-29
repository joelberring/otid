"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { ClubSummary, MapProjectSummary } from "@o-tid/contracts";
import { SWEDISH_TIME_ZONE } from "@o-tid/domain";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { listEn } from "../../i18n/list-en";
import { listSv } from "../../i18n/list-sv";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { raceCopySv } from "../../i18n/race-copy-sv";
import { raceCopyEn } from "../../i18n/workspace-tools-en";
import { raceTypeEn } from "../../i18n/workspace-en";
import { recentDay } from "../../lib/human-date";
import { canCopy, canOpenWorkspace, canSetCourses, courseSettingHref, mapStem, raceHref, type RaceRow } from "../../lib/hub-rows";
import { raceListName } from "../../lib/race-list-name";
import { useLanguage, useLocale, useTexts } from "../language-provider";
import { DateTile, ListRow, RowList, Thumb } from "../ui";
import type { CopySource } from "../copy-race-dialog";
import styles from "./hub.module.css";

/** Dagens datum som etikett («lördag 28 november»), räknat i webbläsaren efter första ritningen (inte i en sparad sida). */
export function TodayLabel() {
  const locale = useLocale();
  const [label, setLabel] = useState("");
  useEffect(() => {
    setLabel(new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(new Date()));
  }, [locale]);
  return <p className={styles.kicker} data-testid="hub-date">{label || " "}</p>;
}

/** Radens namn: arrangemanget, och loppets namn när det säger något (flera lopp, eller ett eget namn). */
export function rowName(row: RaceRow, raceNumber: (index: number) => string): string {
  const name = raceListName(row.race, row.event.races, raceNumber);
  return name && name !== row.event.eventName ? `${row.event.eventName} · ${name}` : row.event.eventName;
}

/** «Tävling · Högdalen · OK Älvsjö-Örby» (typ, karta, klubb), och rollen när den inte är ägare. */
export function useRowMeta(): (row: RaceRow, withClub?: boolean) => string {
  const types = useTexts(raceTypeSv, raceTypeEn).types;
  const copy = useTexts(organizerSv, organizerEn);
  return (row, withClub = true) => [types[row.race.raceType].name, row.race.mapName ? mapStem(row.race.mapName) : "",
    withClub ? row.race.organiser ?? "" : "", row.event.role === "OWNER" ? "" : copy.eventRole[row.event.role]].filter(Boolean).join(" · ");
}

/**
 * I dag-raden: en gul fylld rad per arrangemang med dagens datum (högst tre), som leder till arbetsytan i tävlingsdagsläge.
 * «I dag» och klockslaget för första start, namnet, klubb och typ, och «Öppna tävlingsdagen →».
 */
export function TodayBar({ rows }: { rows: readonly RaceRow[] }) {
  const text = useTexts(hubSv, hubEn);
  const copy = useTexts(organizerSv, organizerEn);
  const types = useTexts(raceTypeSv, raceTypeEn).types;
  if (rows.length === 0) return null;
  return <ul className={styles.today} data-testid="hub-today">
    {rows.map(row => <li key={row.race.raceId}>
      <Link className={styles.todayRow} href={raceHref(row)}>
        <span className={styles.todayWhen}>{text.today}{row.race.firstStartTime ? ` ${row.race.firstStartTime.replace(":", ".")}` : ""}</span>
        <span className={styles.todayName}>{rowName(row, copy.raceNumber)}</span>
        <span className={styles.todayMeta}>{[row.race.organiser, types[row.race.raceType].name,
          row.event.role === "OWNER" ? "" : copy.eventRole[row.event.role]].filter(Boolean).join(" · ")}</span>
        <span className={styles.todayGo}><span className={styles.wide}>{text.openRaceDay} </span><span aria-hidden="true">→</span></span>
      </Link>
    </li>)}
  </ul>;
}

/** Små textlänkar till höger på raden: Banläggning (eller Resultat för genomförda) och Kopiera. */
function RowActions({ row, past, onCopy }: { row: RaceRow; past: boolean; onCopy?: ((source: CopySource) => void) | undefined }) {
  const text = useTexts(hubSv, hubEn);
  const copyText = useTexts(raceCopySv, raceCopyEn);
  const copy = useTexts(organizerSv, organizerEn);
  const name = rowName(row, copy.raceNumber);
  return <>
    {past ? canOpenWorkspace(row) && <Link className={styles.textLink} href={`/admin/${encodeURIComponent(row.race.raceId)}/manage?del=resultat`}
      aria-label={`${text.results}: ${name}`}>{text.results}</Link>
      : canSetCourses(row) && <Link className={styles.textLink} href={courseSettingHref(row)} data-testid="open-course-setting"
        aria-label={`${row.race.courseSetting === "MAP" ? text.mapErrors : text.courseSetting}: ${name}`}>
        {row.race.courseSetting === "MAP" ? text.mapErrors : text.courseSetting}</Link>}
    {onCopy && canCopy(row) && <button type="button" className={styles.textLink}
      aria-label={copyText.actionLabel(raceListName(row.race, row.event.races, copy.raceNumber) ?? row.event.eventName)}
      onClick={() => onCopy({ raceId: row.race.raceId, eventName: row.event.eventName, raceName: row.race.raceName, raceDate: row.race.raceDate })}>
      {text.copy}</button>}
  </>;
}

/** Arrangemangens rader med datumbricka; raden leder till arbetsytan. */
export function RaceRows({ rows, past = false, onCopy, testId, label, withClub = true, month = true }: { rows: readonly RaceRow[]; past?: boolean;
  onCopy?: ((source: CopySource) => void) | undefined; testId?: string | undefined; label?: string | undefined; withClub?: boolean; month?: boolean }) {
  const copy = useTexts(organizerSv, organizerEn);
  const meta = useRowMeta();
  return <RowList testId={testId} label={label} className={styles.rows}>
    {rows.map(row => <ListRow key={row.race.raceId} href={raceHref(row)} date={<DateTile date={row.race.raceDate} month={month} />}
      title={rowName(row, copy.raceNumber)} meta={meta(row, withClub)} testId="race-row"
      actions={<span className={styles.rowActions}><RowActions row={row} past={past} onCopy={onCopy} /></span>} />)}
  </RowList>;
}

/** «i går», «i dag» eller datumet utan veckodag, för kartprojektets uppgiftsrad. */
export function useUsedText(): (instant: string) => string {
  const words = useTexts(listSv, listEn);
  const language = useLanguage();
  return instant => {
    const used = recentDay(instant, language, SWEDISH_TIME_ZONE, new Date());
    return used.kind === "date" ? used.text : used.kind === "today" ? words.today : words.yesterday;
  };
}

/**
 * Steg F5: klubbens bild i en klubblista. Ingen bildkolumn när ingen klubb har bild; annars tom plats för den som saknar
 * (namnen linjerar, docs/form.md).
 */
export function clubThumb(clubs: readonly ClubSummary[], club: ClubSummary): ReactNode {
  if (!clubs.some(item => item.pictureUrl)) return undefined;
  return club.pictureUrl ? <Thumb src={club.pictureUrl} alt="" /> : null;
}

/** Bildrutan 4:3 för ett kartprojekt (steg F5: projektets egen bild); utan bild står «Ingen bild än». */
function MapPicture({ src, alt }: { src?: string | null | undefined; alt: string }) {
  const text = useTexts(hubSv, hubEn);
  return src ? <img className={styles.picture} src={src} alt={alt} loading="lazy" decoding="async" data-testid="map-picture" />
    : <span className={styles.noPicture} data-testid="map-no-picture">{text.noImage}</span>;
}

/** Kartprojekten som rutor: bild 4:3, namn (högst två rader) och en uppgiftsrad. */
export function MapTiles({ projects, testId, meta, compact = false }: { projects: readonly MapProjectSummary[]; testId?: string | undefined;
  meta: (project: MapProjectSummary) => ReactNode; compact?: boolean }) {
  return <ul className={`${styles.tiles}${compact ? ` ${styles.compactTiles}` : ""}`} data-testid={testId}>
    {projects.map(project => <li key={project.projectId}>
      <Link className={styles.tile} href={`/organizer/map-projects/${encodeURIComponent(project.projectId)}`} data-testid="map-project-tile">
        <MapPicture src={project.pictureUrl} alt="" />
        <span className={styles.tileName}>{project.name}</span>
        <span className={styles.tileMeta}>{meta(project)}</span>
      </Link>
    </li>)}
  </ul>;
}
