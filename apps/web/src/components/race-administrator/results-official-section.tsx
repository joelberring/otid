"use client";

import { useEffect, useRef, useState } from "react";
import { resultsOfficialEn } from "../../i18n/workspace-tools-en";
import { useTexts } from "../language-provider";
import { formatDayMonthTime } from "@o-tid/domain";
import styles from "../race-administrator-workspace.module.css";
import { resultsOfficialSv } from "../../i18n/results-official-sv";
import { mispunchedEntries } from "../../lib/section-status";
import { Button, Notice, Section } from "../ui";
import type { Workspace } from "./workspace-state";


/**
 * "Resultaten är klara" (PLAN.md steg 27): en knapp som fastställer hela loppet, märker listorna Officiella resultat och ger
 * IOF-filen för Eventor; "Gör resultaten preliminära igen" ångrar. Ändras ett resultat efteråt visas listorna som preliminära
 * tills arrangören trycker igen. Finns inte för Träning och Liten tävling.
 */
export function ResultsOfficialSection({ ws }: { ws: Workspace }) {
  const text = useTexts(resultsOfficialSv, resultsOfficialEn);
  const { authenticated, busy, data, disabled, downloadOfficialResults, functionary, loadResultsOfficial, markResults, operation, pending,
    raceId, resultsOfficial, resultsOfficialBlocked, resultsOfficialMessage, resultsOfficialRequest, openCorrection, shows } = ws;
  const visible = shows("RESULTS");
  // Läses när Resultat visas och på nytt när arbetsytans lista läses om (ett beslut kan göra resultaten inaktuella),
  // men först när inget annat anrop pågår.
  const loadedFor = useRef<unknown>(undefined);
  useEffect(() => {
    if (!visible || !authenticated || busy || operation.current || pending.current || loadedFor.current === data) return;
    loadedFor.current = data;
    void loadResultsOfficial().then(outcome => { if (outcome === "aborted" && loadedFor.current === data) loadedFor.current = undefined; });
  }, [visible, authenticated, data, busy]);
  const timeZone = data?.timeZone ?? "Europe/Stockholm";
  const official = resultsOfficial?.official;
  const retry = !!resultsOfficialRequest && resultsOfficialMessage?.tone === "error";
  const unconfirmed = data ? mispunchedEntries(data).length : 0;
  const onlyUnknown = !!resultsOfficialBlocked && resultsOfficialBlocked.classes.length === 0 &&
    resultsOfficialBlocked.raceBlockers.length === 1 && resultsOfficialBlocked.raceBlockers[0] === "UNKNOWN_CARD_UNRESOLVED";
  const [acceptUnknown, setAcceptUnknown] = useState(false);
  useEffect(() => setAcceptUnknown(false), [resultsOfficialBlocked]);
  return <Section id={`results-official-${raceId}`} title={text.title} help={official?.current ? undefined : text.help}>
    <div className={styles.disclosureBody} data-testid="results-official">
      {!resultsOfficial ? <p className={styles.muted} role="status">{text.loading}</p>
        : official?.current ? <Notice tone="ok">{text.official(formatDayMonthTime(official.finalizedAt, timeZone))}</Notice>
          : official ? <Notice tone="attention">{text.changed(formatDayMonthTime(official.finalizedAt, timeZone))}</Notice>
            : <p className={styles.muted}>{text.preliminary}</p>}
      {unconfirmed > 0 && !official?.current && <p className={styles.muted} role="note" data-testid="unconfirmed-mispunched">
        {text.unconfirmedMispunched(unconfirmed)}</p>}
      {resultsOfficialBlocked && <Notice tone="attention" role="alert"><p><strong>{text.blockedTitle}</strong></p>
        <ul className={styles.changeList}>
          {resultsOfficialBlocked.raceBlockers.map(code => <li key={code}>{code === "UNKNOWN_CARD_UNRESOLVED"
            ? text.unknownCardsCount(resultsOfficialBlocked.unknownReadoutCount ?? 0) : text.blockers[code]}</li>)}
          {resultsOfficialBlocked.classes.map(row => {
            // Steg 38: hinder som gäller en löpare visas med namn, vad man gör och "Öppna" till deltagarkortet.
            const entries = (row.entries ?? []).filter(issue => text.entryIssues[issue.code]);
            const covered = new Set(entries.map(issue => issue.code));
            const rest = row.blockerCodes.filter(code => !covered.has(code));
            return [
              ...(rest.length > 0 ? [<li key={row.classId}>{text.blockedClass(row.className,
                rest.map(code => code === "MISSING_RESULT_REVISION" ? text.missingResults : text.blockers[code]).join(" "))}</li>] : []),
              ...entries.map(issue => <li key={`${issue.entryId}-${issue.code}`} className={styles.issueRow}>
                <span>{text.entryIssue(row.className, issue.displayName, text.entryIssues[issue.code]!)}</span>
                {!functionary && <Button variant="secondary" disabled={disabled} aria-label={text.openEntryFor(issue.displayName)}
                  onClick={() => openCorrection(issue.entryId)}>{text.openEntry}</Button>}
              </li>)
            ];
          })}
        </ul></Notice>}
      {/* Ägaren 2026-12-09: okända avläsningar hindrar bara tills arrangören uttryckligen fastställer ändå. */}
      {onlyUnknown && <div data-testid="accept-unknown-readouts">
        <label><input type="checkbox" checked={acceptUnknown} disabled={disabled}
          onChange={event => setAcceptUnknown(event.target.checked)} /> {text.acceptUnknown}</label>
        <div className={styles.actions}><Button variant="primary" disabled={disabled || !acceptUnknown}
          onClick={() => void markResults("OFFICIAL", true)}>{text.markAnyway}</Button></div>
      </div>}
      {resultsOfficialMessage && <Notice tone={resultsOfficialMessage.tone} role={resultsOfficialMessage.tone === "ok" ? "status" : "alert"}>
        {resultsOfficialMessage.text}</Notice>}
      <div className={styles.actions}>
        {!official?.current && <Button variant="primary" disabled={disabled || !resultsOfficial} onClick={() => void markResults("OFFICIAL")}>
          {retry && resultsOfficialRequest?.action === "OFFICIAL" ? text.retry : official ? text.markAgain : text.mark}</Button>}
        {official && <Button variant={official.current ? "primary" : "secondary"} disabled={disabled}
          onClick={() => void downloadOfficialResults(official.finalizationId)}>{text.download}</Button>}
        {official && <Button variant="quiet" disabled={disabled} onClick={() => void markResults("PRELIMINARY")}>
          {retry && resultsOfficialRequest?.action === "PRELIMINARY" ? text.retry : text.undo}</Button>}
      </div>
    </div>
  </Section>;
}
