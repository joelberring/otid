"use client";

import Link from "next/link";
import { useTexts, useLocale } from "../language-provider";
import { radioEn } from "../../i18n/workspace-more-en";
import React, { useMemo, useState, type ReactNode } from "react";
import { useListTexts, type ListTexts } from "./use-list-texts";
import { formatDayMonthTime, formatDuration } from "@o-tid/domain";
import { resultListCsv, type ResultView } from "../../lib/lists/csv";
import { clubSummary, clubSummaryTotal, courseLine, filterResults, resultClassNames, resultClubs, resultsByClub, splitGroups, commonSplitGroup, type RelayClass,
  type RelayTeam, type ResultClass, type ResultListModel, type ResultRow } from "../../lib/lists/result-list-model";
import { RadioLive } from "../radio/radio-live";
import { Explain } from "../ui";
import { RunnerForking } from "../forking/runner-forking";
import { forkingSv } from "../../i18n/forking-sv";
import { forkingEn } from "../../i18n/forking-en";
import type { CourseForkingView } from "@o-tid/contracts";
import { radioSv } from "../../i18n/radio-sv";
import { download, ListFrame, useClubFilter, type IofExport } from "./list-frame";
import styles from "./lists.module.css";

const duration = (ms: number | null) => ms === null ? "" : formatDuration(ms);
const behind = (ms: number | null) => ms === null ? "" : ms === 0 ? "" : `+${formatDuration(ms)}`;
const slug = (value: string) => value.replace(/\W+/g, "-");

/** Arbetsytans märkning av en rad (PLAN.md steg 25): kort märke med förklaring och diskens orsak. Aldrig publikt. */
/** `warning`: sen eller tidig start ("! Sen start"); annars en notis utan utropstecken (start från stämpling). */
export type ResultRowNote = { mark?: string | undefined; detail?: string | undefined; warning?: boolean | undefined;
  disqualificationReason?: string | undefined };
/** PLAN.md steg 30: stjärnan för att följa en löpare eller klubb, bara på den publika listan. */
export type ResultListFollow = { runner: (row: ResultRow) => ReactNode; club: (club: string) => ReactNode };
type Context = { raceId: string; links: boolean; radioTimeZone: string; notes?: ReadonlyMap<string, ResultRowNote> | undefined;
  follow?: ResultListFollow | undefined };

const noteOf = (row: ResultRow, context: Context) => row.publicResultId ? context.notes?.get(row.publicResultId) : undefined;

/** Klassens radiokontroller (ADR-0172 beslut 5), om tävlingen har radio och någon passerat. */
function ClassRadio({ raceClass, context }: { raceClass: ResultClass; context: Context }) {
  if (!raceClass.radio) return null;
  return <RadioLive radio={raceClass.radio} timeZone={context.radioTimeZone} raceId={context.raceId} links={context.links} className={raceClass.name} />;
}

/** Länk till sträcktidsanalysen för klassen (bara publikt; rogaining har ingen). */
function AnalysisLink({ className, context }: { className: string; context: Context }) {
  const t = useListTexts().results;
  if (!context.links) return null;
  return <Link className={styles.headLink} href={`/results/${context.raceId}/splits?class=${encodeURIComponent(className)}`}
    aria-label={t.analysisLinkLabel(className)}>{t.analysisLink}</Link>;
}

function Status({ row, context }: { row: ResultRow; context: Context }) {
  const t = useListTexts().results;
  const label = row.status === "OK" && row.reason === "MANUAL_APPROVAL" ? t.manualApproval : t.status[row.status];
  const reason = row.status === "DSQ" ? noteOf(row, context)?.disqualificationReason : undefined;
  return <td className={`${styles.status} ${styles.statusCol}`} data-status={row.status}>{label}
    {row.status === "MP" && row.missingControls.length > 0 && <span className={styles.sub}>{t.missing(row.missingControls.join(", "))}</span>}
    {reason && <span className={styles.sub} data-testid="list-dsq-reason">{reason}</span>}</td>;
}

/** Löparens namn, länkat till resultatsidan på den publika sidan. Klubb och variant under namnet. */
function Runner({ row, context, club = true, forking }: { row: ResultRow; context: Context; club?: boolean;
  /** Steg 49: "Visa gafflingar" påslaget i en gafflad klass. */
  forking?: CourseForkingView | undefined }) {
  const t = useListTexts().results;
  const name = context.links && row.publicResultId
    ? <Link href={`/results/${context.raceId}/participants/${row.publicResultId}`}>{row.name}</Link> : row.name;
  return <th scope="row">
    {context.follow && row.publicResultId ? <span className={styles.nameLine}>{name}{context.follow.runner(row)}</span> : name}
    {club && <span className={styles.subMobile}>{row.club ?? ""}</span>}
    {row.variant && <span className={styles.sub}>{t.variant(row.variant)}</span>}
    {forking && row.variant && <span className={styles.forking}><RunnerForking view={forking} code={row.variant} name={row.name} /></span>}
    <RowMark row={row} context={context} />
  </th>;
}

/**
 * Arbetsytan: "! Sen start" (eller notisen "Start från stämpling"). Förklaringen visas vid tryck (Explain), står i namnet
 * för skärmläsare och som verktygstips med mus.
 */
function RowMark({ row, context }: { row: ResultRow; context: Context }) {
  const note = noteOf(row, context);
  if (!note?.mark) return null;
  const mark = <>{note.warning ? "! " : ""}{note.mark}</>;
  return <span className={note.warning ? styles.rowMark : styles.rowNotice} data-testid="list-row-mark">
    {note.detail ? <Explain text={note.detail}>{mark}</Explain> : mark}</span>;
}

/**
 * Rogainingklass (ADR-0170 beslut 5): placering efter summa och sedan tid. Poäng och straff visas på bred skärm;
 * på mobil summa med tiden under.
 */
function ScoredClassBlock({ raceClass, context }: { raceClass: ResultClass; context: Context }) {
  const t = useListTexts().results;
  const id = `result-class-${slug(raceClass.name)}`;
  const score = (row: ResultRow, value: (score: NonNullable<ResultRow["score"]>) => number) => row.score ? value(row.score) : "";
  return <section className={styles.block} aria-labelledby={id}>
    <div className={styles.blockHead}><h3 id={id}>{raceClass.name}</h3><p>{t.runners(raceClass.rows.length)}</p></div>
    <p className={styles.note}>{t.scoredHelp}</p>
    <table className={styles.table} aria-labelledby={id}>
      <thead><tr><th scope="col" className={styles.place}>{t.place}</th><th scope="col">{t.name}</th>
        <th scope="col" className={styles.wideOnly}>{t.club}</th>
        <th scope="col" className={`${styles.num} ${styles.narrow} ${styles.wideOnly}`}>{t.points}</th>
        <th scope="col" className={`${styles.num} ${styles.narrow} ${styles.wideOnly}`}>{t.penalty}</th>
        <th scope="col" className={`${styles.num} ${styles.narrow}`}>{t.total}</th>
        <th scope="col" className={`${styles.num} ${styles.narrow} ${styles.wideOnly}`}>{t.time}</th>
        <th scope="col" className={styles.statusCol}>{t.statusColumn}</th></tr></thead>
      <tbody>{raceClass.rows.map((row, index) => <tr key={row.publicResultId ?? `${row.name}-${index}`} data-status={row.status}>
        <td className={styles.place}>{row.place ?? ""}</td>
        <Runner row={row} context={context} />
        <td className={styles.wideOnly}>{row.club ?? ""}</td>
        <td className={`${styles.num} ${styles.wideOnly}`}>{score(row, value => value.controlPoints)}</td>
        <td className={`${styles.num} ${styles.wideOnly} ${styles.muted}`}>{row.score && row.score.penalty > 0 ? `−${row.score.penalty}` : ""}</td>
        <td className={styles.num}><span className={styles.strong}>{score(row, value => value.total)}</span>
          <span className={styles.subMobile}>{duration(row.timeMs)}</span></td>
        <td className={`${styles.num} ${styles.wideOnly}`}>{duration(row.timeMs)}</td>
        <Status row={row} context={context} />
      </tr>)}</tbody>
    </table>
  </section>;
}

/** Rogaining "med sträcktider": de räknade kontrollerna i stämplingsordning med poäng och tid från start. */
function ScoredControlsBlock({ raceClass, context }: { raceClass: ResultClass; context: Context }) {
  const t = useListTexts().results;
  const id = `result-controls-${slug(raceClass.name)}`;
  return <section className={styles.block} aria-labelledby={id}>
    <div className={styles.blockHead}><h3 id={id}>{raceClass.name}</h3><p>{t.scoredControls}</p></div>
    <table className={`${styles.table} ${styles.scoredTable}`} aria-labelledby={id}>
      <thead><tr><th scope="col" className={styles.place}>{t.place}</th><th scope="col" className={styles.nameCol}>{t.name}</th>
        <th scope="col" className={`${styles.num} ${styles.scoreCol}`}>{t.total}</th><th scope="col">{t.scoredControls}</th></tr></thead>
      <tbody>{raceClass.rows.map((row, index) => {
        const times = new Map(row.splits.map(split => [split.controlCode, split.elapsedMs]));
        return <tr key={row.publicResultId ?? `${row.name}-${index}`}>
          <td className={styles.place}>{row.place ?? ""}</td>
          <th scope="row">{context.links && row.publicResultId
            ? <Link href={`/results/${context.raceId}/participants/${row.publicResultId}`}>{row.name}</Link> : row.name}
            <span className={styles.sub}>{row.status === "OK" ? duration(row.timeMs) : t.status[row.status]}</span></th>
          <td className={`${styles.num} ${styles.strong}`}>{row.score?.total ?? ""}</td>
          <td><ol className={styles.scoredControls}>{(row.score?.controls ?? []).map(control => <li key={control.controlCode}>
            <strong>{t.scoredControl(control.controlCode, control.points)}</strong>
            {times.has(control.controlCode) && <span className={styles.muted}> {formatDuration(times.get(control.controlCode)!)}</span>}
          </li>)}</ol></td>
        </tr>;
      })}</tbody>
    </table>
  </section>;
}

function ClassBlock({ raceClass, context }: { raceClass: ResultClass; context: Context }) {
  const locale = useLocale();
  const radioText = useTexts(radioSv, radioEn), forkingText = useTexts(forkingSv, forkingEn);
  const { results: t, course } = useListTexts();
  const [showForking, setShowForking] = useState(false);
  if (raceClass.scored) return <ScoredClassBlock raceClass={raceClass} context={context} />;
  const id = `result-class-${slug(raceClass.name)}`;
  // Steg 49: en gafflad klass kan visa en liten banbild per löpare med varianten markerad.
  const forking = raceClass.course?.forking;
  return <section className={styles.block} aria-labelledby={id}>
    <div className={styles.blockHead}><h3 id={id}>{raceClass.name}</h3>
      {raceClass.course && <p className={styles.course}>{courseLine(raceClass.course, course, locale)}</p>}
      <p>{raceClass.rows.length === 0 && raceClass.radio ? radioText.live.noneFinished : t.runners(raceClass.rows.length)}</p>
      {raceClass.rows.some(row => row.hasSplits ?? row.splits.length > 0) && <AnalysisLink className={raceClass.name} context={context} />}
      {forking && raceClass.rows.some(row => row.variant) && <button type="button" className={styles.toggle} aria-pressed={showForking}
        aria-label={`${forkingText.showForking}: ${raceClass.name}`} onClick={() => setShowForking(!showForking)}>{forkingText.showForking}</button>}</div>
    {raceClass.mixedCourses && <p className={styles.notice}>{t.mixedCourses}</p>}
    {raceClass.rows.length > 0 && <table className={styles.table} aria-labelledby={id}>
      <thead><tr><th scope="col" className={styles.place}>{t.place}</th><th scope="col">{t.name}</th>
        <th scope="col" className={styles.wideOnly}>{t.club}</th><th scope="col" className={`${styles.num} ${styles.narrow}`}>{t.time}</th>
        <th scope="col" className={`${styles.num} ${styles.narrow} ${styles.wideOnly}`}>{t.behind}</th>
        <th scope="col" className={styles.statusCol}>{t.statusColumn}</th></tr></thead>
      <tbody>{raceClass.rows.map((row, index) => <tr key={row.publicResultId ?? `${row.name}-${index}`} data-status={row.status}>
        <td className={styles.place}>{row.place ?? ""}</td>
        <Runner row={row} context={context} forking={showForking ? forking : undefined} />
        <td className={styles.wideOnly}>{row.club ?? ""}</td>
        <td className={styles.num}><span className={row.status === "OK" ? styles.strongTime : undefined}>{duration(row.timeMs)}</span>
          {row.behindMs ? <span className={styles.subMobile}>{behind(row.behindMs)}</span> : null}</td>
        <td className={`${styles.num} ${styles.wideOnly} ${styles.muted}`}>{behind(row.behindMs)}</td>
        <Status row={row} context={context} />
      </tr>)}</tbody>
    </table>}
    <ClassRadio raceClass={raceClass} context={context} />
  </section>;
}

function teamStatus(t: ListTexts["results"], team: RelayTeam): string {
  return team.status === "RUNNING" && team.currentLeg ? t.outOnLeg(team.currentLeg) : t.teamStatus[team.status];
}

/** Stafett per klass: lagen med placering, tid och status, och sträcklöparna under varje lag. */
function RelayBlock({ raceClass, context }: { raceClass: RelayClass; context: Context }) {
  const t = useListTexts().results;
  const id = `result-relay-${slug(raceClass.name)}`;
  return <section className={styles.block} aria-labelledby={id}>
    <div className={styles.blockHead}><h3 id={id}>{raceClass.name}</h3><p>{t.legs(raceClass.legCount)} · {t.teams(raceClass.teams.length)}</p></div>
    {raceClass.teams.length === 0 ? <p className={styles.empty}>{t.empty}</p> :
      <table className={styles.table} aria-label={t.teamResults(raceClass.name)}>
        <thead><tr><th scope="col" className={styles.place}>{t.place}</th><th scope="col">{t.team}</th>
          <th scope="col" className={`${styles.num} ${styles.narrow}`}>{t.time}</th>
          <th scope="col" className={`${styles.num} ${styles.narrow} ${styles.wideOnly}`}>{t.behind}</th>
          <th scope="col" className={styles.statusCol}>{t.statusColumn}</th></tr></thead>
        {raceClass.teams.map(team => <tbody key={team.number} className={styles.team} data-status={team.status}>
          <tr>
            <td className={styles.place}>{team.position ?? ""}</td>
            <th scope="rowgroup">{team.number} {team.name}<span className={styles.sub}>{team.organisationName ?? ""}
              {team.restarted ? ` · ${t.restartedTeam}` : ""}</span></th>
            <td className={styles.num}>{duration(team.elapsedMs)}</td>
            <td className={`${styles.num} ${styles.wideOnly} ${styles.muted}`}>{behind(team.timeBehindMs)}</td>
            <td className={`${styles.status} ${styles.statusCol}`} data-status={team.status}>{teamStatus(t, team)}</td>
          </tr>
          {team.legs.map(leg => <tr key={`${leg.leg}:${leg.legOrder}`} className={styles.legRow}>
            <td className={styles.place}>{t.legShort(leg.leg)}</td>
            <th scope="row">{context.links
              ? <Link href={`/results/${context.raceId}/participants/${leg.publicResultId}`}>{leg.givenName} {leg.familyName}</Link>
              : `${leg.givenName} ${leg.familyName}`}{leg.restarted && <span className={styles.muted}> · {t.restarted}</span>}
              {(leg.courseName || leg.variantCode || leg.changedOver) && <span className={styles.sub}>
                {[leg.courseName, leg.variantCode ? t.variant(leg.variantCode) : null, leg.changedOver ? t.changedOver : null]
                  .filter(Boolean).join(" · ")}</span>}</th>
            <td className={styles.num}>{leg.status === "OK" ? duration(leg.elapsedMs) : ""}
              {leg.legPosition !== null && <span className={styles.sub}>({leg.legPosition})</span>}</td>
            <td className={styles.wideOnly} />
            <td className={`${styles.status} ${styles.statusCol}`} data-status={leg.status ?? "RUNNING"}>
              {leg.status ? t.status[leg.status] : ""}</td>
          </tr>)}
        </tbody>)}
      </table>}
  </section>;
}

function SplitsBlock({ raceClass, context }: { raceClass: ResultClass; context: Context }) {
  const t = useListTexts().results;
  const pendingSplits = raceClass.rows.some(row => row.hasSplits && row.splits.length === 0);
  // Ägaren 2026-12-01: en gafflad klass samlas i en tabell; gafflade sträckor är tiden mellan gemensamma kontroller.
  const groups = useMemo(() => {
    if (pendingSplits || raceClass.scored) return [];
    const common = commonSplitGroup(raceClass);
    return common ? [common] : splitGroups(raceClass);
  }, [raceClass, pendingSplits]);
  const forkingText = useTexts(forkingSv, forkingEn);
  if (pendingSplits) {
    return <section className={styles.block} aria-label={raceClass.name}>
      <div className={styles.blockHead}><h3>{raceClass.name}</h3></div>
      <p className={styles.empty} role="status">{t.loading}</p>
    </section>;
  }
  if (raceClass.scored) return <ScoredControlsBlock raceClass={raceClass} context={context} />;
  if (groups.length === 0) return <section className={styles.block} aria-label={raceClass.name}>
    <div className={styles.blockHead}><h3>{raceClass.name}</h3></div>
    {raceClass.radio ? <ClassRadio raceClass={raceClass} context={context} /> : <p className={styles.empty}>{t.noSplits}</p>}</section>;
  return <>{groups.map(group => {
    const title = group.variant ? t.variantHeading(group.className, group.variant) : group.className;
    const id = `result-splits-${slug(title)}`;
    return <section key={title} className={styles.block} aria-labelledby={id}>
      <div className={styles.blockHead}><h3 id={id}>{title}</h3><p>{t.runners(group.rows.length)}</p>
        <AnalysisLink className={group.className} context={context} /></div>
      {group.table.columns.some(column => column.forked) && <p className={styles.muted}>{forkingText.helpCommonList}</p>}
      <div className={styles.splitScroll}>
        <table className={`${styles.table} ${styles.splitTable}`} aria-labelledby={id}>
          <thead><tr><th scope="col" className={styles.place}>{t.place}</th><th scope="col" className={styles.stick}>{t.name}</th>
            <th scope="col" className={styles.num}>{t.time}</th>
            {group.table.columns.map((column, index) => {
              const to = column.kind === "FINISH" ? t.finish : t.controlHeading(column.controlCode, column.occurrence);
              if (!column.forked || column.fromCode === undefined) return <th key={index} scope="col" className={styles.num}>{to}</th>;
              const from = column.fromCode === "START" ? forkingText.start : String(column.fromCode);
              return <th key={index} scope="col" className={styles.num} title={forkingText.forkedLegLabel(from, to)}>
                {forkingText.legHeading(from, to)}<span className={styles.sub}>{forkingText.forkedLeg}</span></th>;
            })}
          </tr></thead>
          <tbody>{group.rows.map((row, index) => <tr key={row.publicResultId ?? `${row.name}-${index}`}>
            <td className={styles.place}>{row.place ?? ""}</td>
            <th scope="row" className={styles.stick}>{context.links && row.publicResultId
              ? <Link href={`/results/${context.raceId}/participants/${row.publicResultId}`}>{row.name}</Link> : row.name}
              <span className={styles.sub}>{row.status === "OK" ? row.club ?? "" : t.status[row.status]}</span></th>
            <td className={styles.num}>{duration(row.timeMs)}{row.behindMs ? <span className={styles.sub}>{behind(row.behindMs)}</span> : null}</td>
            {group.table.rows[index]!.cells.map((cell, column) => <td key={column} className={styles.leg}>
              {cell ? <>{cell.legMs === null ? <span className={styles.muted}>–</span>
                : <span className={cell.best ? styles.best : undefined}>{formatDuration(cell.legMs)}</span>}
                {cell.best && <span className={styles.hiddenLabel}> ({t.bestLeg})</span>}
                {cell.place !== null && <small> ({cell.place})</small>}
                <span className={styles.total}>{formatDuration(cell.elapsedMs)}</span></> : <span className={styles.muted}>–</span>}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </section>;
  })}
  {raceClass.radio && <section className={styles.block} aria-label={raceClass.name}><ClassRadio raceClass={raceClass} context={context} /></section>}</>;
}

function RelayLegs({ raceClass }: { raceClass: RelayClass }) {
  const t = useListTexts().results;
  return <>{raceClass.legs.map(leg => {
    const id = `result-leg-${slug(raceClass.name)}-${leg.leg}`;
    return <section key={leg.leg} className={styles.block} aria-labelledby={id}>
      <div className={styles.blockHead}><h3 id={id}>{t.legResults(raceClass.name, leg.leg)}</h3></div>
      <table className={styles.table} aria-label={t.legResults(raceClass.name, leg.leg)}>
        <thead><tr><th scope="col" className={styles.place}>{t.place}</th><th scope="col">{t.runner}</th><th scope="col">{t.team}</th>
          <th scope="col" className={`${styles.num} ${styles.narrow}`}>{t.time}</th>
          <th scope="col" className={`${styles.num} ${styles.narrow} ${styles.wideOnly}`}>{t.behind}</th></tr></thead>
        <tbody>{leg.results.map(result => <tr key={result.teamNumber}>
          <td className={styles.place}>{result.position ?? ""}</td>
          <th scope="row">{result.givenName} {result.familyName}{(result.variantCode || result.restarted) && <span className={styles.sub}>
            {[result.variantCode ? t.variant(result.variantCode) : null, result.restarted ? t.restarted : null].filter(Boolean).join(" · ")}</span>}</th>
          <td>{result.teamNumber} {result.teamName}</td>
          <td className={`${styles.num} ${result.status === "OK" ? "" : styles.status}`} data-status={result.status}>
            {result.status === "OK" ? duration(result.elapsedMs) : t.status[result.status]}</td>
          <td className={`${styles.num} ${styles.wideOnly} ${styles.muted}`}>{behind(result.timeBehindMs)}</td>
        </tr>)}</tbody>
      </table>
    </section>;
  })}</>;
}

function ByClub({ model, context }: { model: ResultListModel; context: Context }) {
  const t = useListTexts().results;
  const groups = useMemo(() => resultsByClub(model), [model]);
  return <>{groups.map(group => {
    const id = `result-club-${slug(group.club ?? "none")}`;
    const facts = [group.summary.runners > 0 && t.clubSummary(group.summary.runners, group.summary.approved, group.summary.podium),
      group.teams.length > 0 && t.clubTeams(group.teams.length)].filter(Boolean).join(" · ");
    return <section key={group.club ?? ""} className={styles.block} aria-labelledby={id}>
      <div className={styles.blockHead}><h3 id={id}>{group.club ?? t.noClub}</h3><p>{facts}</p>
        {group.club && context.follow?.club(group.club)}</div>
      <table className={styles.table} aria-labelledby={id}>
        <thead><tr><th scope="col">{t.name}</th><th scope="col" className={styles.classCol}>{t.className}</th>
          <th scope="col" className={styles.place}>{t.place}</th><th scope="col" className={`${styles.num} ${styles.narrow}`}>{t.time}</th>
          <th scope="col" className={styles.statusCol}>{t.statusColumn}</th></tr></thead>
        <tbody>
          {group.runners.map(({ className, result }, index) => <tr key={result.publicResultId ?? `${result.name}-${index}`}>
            <Runner row={result} context={context} club={false} />
            <td className={styles.classCol}>{className}</td>
            <td className={styles.place}>{result.place ?? ""}</td>
            <td className={styles.num}>{result.score && <span className={styles.strong}>{t.pointsShort(result.score.total)} · </span>}
              {duration(result.timeMs)}</td>
            <Status row={result} context={context} />
          </tr>)}
          {group.teams.map(({ className, team }) => <tr key={`${className}-${team.number}`}>
            <th scope="row">{team.number} {team.name}<span className={styles.sub}>{team.legs.map(leg => `${leg.givenName} ${leg.familyName}`).join(", ")}</span></th>
            <td className={styles.classCol}>{className}</td>
            <td className={styles.place}>{team.position ?? ""}</td>
            <td className={styles.num}>{duration(team.elapsedMs)}</td>
            <td className={`${styles.status} ${styles.statusCol}`} data-status={team.status}>{teamStatus(t, team)}</td>
          </tr>)}
        </tbody>
      </table>
    </section>;
  })}</>;
}

/**
 * ADR-0191 beslut 2: sammanställning per klubb som i MeOS – startande, fullföljda och placeringarna 1–3, med totalrad.
 * Klubbnamnet byter till klubbfiltret, så att klubbens lista är ett klick bort.
 */
function ClubSummary({ model, onClub }: { model: ResultListModel; onClub: (club: string) => void }) {
  const t = useListTexts().results;
  const rows = useMemo(() => clubSummary(model), [model]);
  const total = clubSummaryTotal(rows);
  const s = t.summary;
  return <section className={styles.block} aria-labelledby="result-club-summary">
    <div className={styles.blockHead}><h3 id="result-club-summary">{t.titles.CLUBS}</h3><p>{s.help}</p></div>
    <table className={`${styles.table} ${styles.summaryTable}`} aria-labelledby="result-club-summary">
      <thead><tr><th scope="col">{s.club}</th><th scope="col" className={styles.num}>{s.starters}</th>
        <th scope="col" className={styles.num}>{s.finished}</th>
        <th scope="col" className={styles.num}><Explain text={s.firstLong}>{s.first}</Explain></th>
        <th scope="col" className={styles.num}><Explain text={s.secondLong}>{s.second}</Explain></th>
        <th scope="col" className={styles.num}><Explain text={s.thirdLong}>{s.third}</Explain></th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.club ?? ""}>
        <th scope="row">{row.club ? <button type="button" className={styles.person} onClick={() => onClub(row.club!)}>{row.club}</button> : t.noClub}</th>
        <td className={styles.num}>{row.starters}</td><td className={styles.num}>{row.finished}</td>
        <td className={styles.num}>{row.first || ""}</td><td className={styles.num}>{row.second || ""}</td><td className={styles.num}>{row.third || ""}</td>
      </tr>)}</tbody>
      <tfoot><tr><th scope="row">{s.total}</th><td className={styles.num}>{total.starters}</td><td className={styles.num}>{total.finished}</td>
        <td className={styles.num}>{total.first}</td><td className={styles.num}>{total.second}</td><td className={styles.num}>{total.third}</td></tr></tfoot>
    </table>
  </section>;
}

/**
 * Resultatlistorna (PLAN.md steg 13): per klass, med sträcktider och per klubb; stafett som lagresultat med
 * sträcklöpare och sträckresultat. Samma komponent i arbetsytan och på den publika sidan (där namnen länkar
 * till löparens resultatsida).
 */
export function ResultLists({ model, raceId, race, raceDate, links, iof, status, notes, follow, onViewChange }: {
  model: ResultListModel; raceId: string; race: string; raceDate: string; links: boolean; iof?: IofExport | undefined; status?: ReactNode;
  /** Arbetsytans märkning per publikt resultat-id (PLAN.md steg 25). */
  notes?: ReadonlyMap<string, ResultRowNote> | undefined;
  /** Den publika listan: följ löpare och klubb (PLAN.md steg 30). */
  follow?: ResultListFollow | undefined;
  /** Anropas vid vybyte (t.ex. så listläsaren kan hämta fulla sträcktider först när Sträcktider öppnas). */
  onViewChange?: ((view: ResultView) => void) | undefined;
}) {
  const text = useListTexts(), t = text.results;
  const [view, setView] = useState<ResultView>("CLASS");
  const selectView = (next: ResultView) => { setView(next); onViewChange?.(next); };
  const [query, setQuery] = useState("");
  const [className, setClassName] = useState("");
  const [club, setClub] = useClubFilter(links);
  const classNames = useMemo(() => resultClassNames(model), [model]);
  const clubs = useMemo(() => resultClubs(model), [model]);
  const selected = classNames.includes(className) ? className : "";
  const selectedClub = clubs.includes(club) ? club : "";
  const shown = useMemo(() => filterResults(model, query, selected, selectedClub), [model, query, selected, selectedClub]);
  const count = shown.classes.reduce((sum, row) => sum + row.rows.length, 0);
  const teams = shown.relayClasses.reduce((sum, row) => sum + row.teams.length, 0);
  const context: Context = { raceId, links, radioTimeZone: model.radioTimeZone ?? "Europe/Stockholm", notes, follow };
  const views = (["CLASS", "SPLITS", "CLUB", "CLUBS"] as const).map(id => ({ id, label: t.views[id] }));
  const empty = model.classes.length === 0 && model.relayClasses.every(row => row.teams.length === 0);
  return <ListFrame title={t.titles[view]} race={race} toolbar={{
    views, view, onView: selectView, query, onQuery: setQuery, searchPlaceholder: text.searchPlaceholder,
    classes: classNames, className: selected, onClass: setClassName, clubs, club: selectedClub, onClub: setClub,
    count: [count > 0 && t.runners(count), teams > 0 && t.teams(teams)].filter(Boolean).join(" · ") || t.runners(0), iof,
    onCsv: () => download(`${text.csv.files.results[view]}${selectedClub ? `-${selectedClub.replace(/\W+/g, "-")}` : ""}-${raceDate}.csv`,
      resultListCsv(view, shown, text), "text/csv;charset=utf-8")
  }}>
    {status}
    <Standing model={model} />
    {empty ? <p className={styles.nothing}>{t.empty}</p>
      : shown.classes.length === 0 && shown.relayClasses.length === 0 ? <p className={styles.nothing}>{text.noMatches}</p>
        : view === "CLASS" ? <>
          {shown.relayClasses.map(raceClass => <RelayBlock key={raceClass.name} raceClass={raceClass} context={context} />)}
          {shown.classes.map(raceClass => <ClassBlock key={raceClass.name} raceClass={raceClass} context={context} />)}</>
          : view === "SPLITS" ? <>
            {shown.relayClasses.map(raceClass => <RelayLegs key={raceClass.name} raceClass={raceClass} />)}
            {shown.classes.map(raceClass => <SplitsBlock key={raceClass.name} raceClass={raceClass} context={context} />)}</>
            : view === "CLUB" ? <ByClub model={shown} context={context} />
              : <ClubSummary model={shown} onClub={value => { setClub(value); selectView("CLUB"); }} />}
  </ListFrame>;
}

/** "Preliminära resultat" tills tävlingen fastställts, sedan "Officiella resultat (fastställda …)" (PLAN.md steg 25). */
function Standing({ model }: { model: ResultListModel }) {
  const t = useListTexts().results;
  if (!model.standing) return null;
  const label = model.standing.kind === "OFFICIAL"
    ? t.official(formatDayMonthTime(model.standing.finalizedAt, model.standing.timeZone))
    : t.preliminary;
  return <p className={styles.standing} data-standing={model.standing.kind} data-testid="result-standing">{label}</p>;
}
