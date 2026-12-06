"use client";

import { useEffect, useRef } from "react";
import styles from "../race-administrator-workspace.module.css";
import { readoutRereadEn } from "../../i18n/workspace-small-en";
import { uninterpretedReadoutsEn } from "../../i18n/workspace-small-en";
import { correctionEn } from "../../i18n/workspace-small-en";
import { checkinHistoryEn } from "../../i18n/workspace-small-en";
import { checkinConflictReviewEn } from "../../i18n/workspace-small-en";
import { forestWatchEn, raceCorrectionsEn } from "../../i18n/workspace-tools-en";
import { raceAdministratorEn } from "../../i18n/workspace-admin-en";
import { raceWorkspaceNavigationEn } from "../../i18n/workspace-en";
import { useTexts } from "../language-provider";
import { raceAdministratorSv } from "../../i18n/race-administrator-sv";
import { raceWorkspaceNavigationSv } from "../../i18n/race-workspace-navigation-sv";
import { forestWatchSv } from "../../i18n/forest-watch-sv";
import { checkinHistorySv } from "../../i18n/checkin-history-sv";
import { checkinConflictReviewSv } from "../../i18n/checkin-conflict-review-sv";
import { ForestWatchReport } from "../forest-watch-report";
import { CheckinHistoryTable } from "../checkin-history-table";
import { AdministratorConflictEvidence } from "../administrator-conflict-evidence";
import { administratorStartCorrectionRequestSchema } from "@o-tid/contracts";
import { ReadoutControlView } from "./readout-control-view";
import { CorrectionShortcut } from "./correction-shortcut";
import { correctionSv } from "../../i18n/correction-sv";
import { RaceCorrectionsPanel } from "../race-corrections";
import { raceCorrectionsSv } from "../../i18n/race-corrections-sv";
import { ReadoutRereadPanel } from "../readout-reread";
import { UninterpretedReadoutsPanel } from "../uninterpreted-readouts";
import { uninterpretedReadoutsSv } from "../../i18n/uninterpreted-readouts-sv";
import { readoutRereadSv } from "../../i18n/readout-reread-sv";
import { Button, Field, Section } from "../ui";
import type { Workspace } from "./workspace-state";
import { RaceInfo } from "../race-info";
import { CardChangeWishesNotice } from "./card-change-wishes";
import { sectionById } from "../../lib/race-sections";

/** Avläsning: kontrollvyn och hela skogslistan med manuell återkomst. Speakern har en egen sida (ADR-0170). */
export function DuringRaceOverview({ ws }: { ws: Workspace }) {
  const forestText = useTexts(forestWatchSv, forestWatchEn);
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const navigationText = useTexts(raceWorkspaceNavigationSv, raceWorkspaceNavigationEn);
  const { data, disabled, entryId, forestAutoRefresh, forestClass, forestData, forestOpen, forestQuery, forestSortByAge,
    forestStale, functionary, loadForest, prepareReturn, prepareStartCorrection, printPrivate, raceId, select, setEntryId, setForestAutoRefresh,
    setForestClass, setForestOpen, setForestQuery, setForestSortByAge, setTargetStartState, shows, targetStartState, profile } = ws;
  const selectedForest = forestData?.entries.find(row => row.entryId === entryId);
  return <>
    <section className={styles.workflowGroup} id={`workflow-${raceId}-readout`} aria-label={navigationText.steps.READOUT}
      hidden={!shows("READOUT")}>
    {/* Steg 33: typer utan Start-steg (Träning, Rogaining) visar kort info och första start här. */}
    {data && !sectionById(profile, "START") && <RaceInfo info={data.info} firstStartTime={data.firstStartTime} heading="h3" />}
    {/* Ägaren 2026-12-06: nya önskade brickbyten från tävlingssidan (administratören, när valet är på). */}
    {shows("READOUT") && <CardChangeWishesNotice ws={ws} />}
    {data && <ReadoutControlView ws={ws} />}
    <details id={`forest-watch-${raceId}`} className={styles.disclosure} open={forestOpen} onToggle={event => setForestOpen(event.currentTarget.open)}>
      <summary>{text.forestFullList}</summary>
      <div className={styles.disclosureBody}>
      <p className={styles.workflowHelp}>{text.returnHelp}</p>
      <div className={styles.toolbarRow}>
        <label className={styles.check}><input type="checkbox" checked={forestAutoRefresh} disabled={disabled}
          onChange={event => setForestAutoRefresh(event.target.checked)} />{text.forestAutoRefresh}</label>
        <Button variant="secondary" disabled={disabled} onClick={() => void loadForest()}>{forestText.refresh}</Button>
        {forestData && <Button variant="secondary" disabled={disabled} onClick={() => printPrivate("FOREST")}>{forestText.print}</Button>}
      </div>
      {forestAutoRefresh && <p className={styles.workflowHelp}>{text.forestAutoRefreshHelp}</p>}
      {forestData && <>
        <div className={styles.toolbarRow}>
          <Field label={forestText.raceClass}><select value={forestClass} disabled={disabled} onChange={event => setForestClass(event.target.value)}>
            <option value="">{forestText.allClasses}</option>
            {Array.from(new Map(forestData.entries.map(row => [row.classId, row.className]))).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></Field>
          <Field label={forestText.search}><input type="search" value={forestQuery} disabled={disabled} onChange={event => setForestQuery(event.target.value)} /></Field>
          <Button variant="quiet" disabled={disabled} onClick={() => { setForestQuery(""); setForestClass(""); }}>{forestText.clearFilters}</Button>
          <label className={styles.check}><input type="checkbox" checked={forestSortByAge} disabled={disabled}
            onChange={event => setForestSortByAge(event.target.checked)} />{forestText.ageSort}</label>
        </div>
        <details id={`forest-return-${raceId}`} className={styles.disclosure}>
          <summary>{text.returnSelected}: {selectedForest?.displayName ?? text.returnChoose}</summary>
          <div className={styles.toolbarRow}>
            <Button disabled={disabled || forestStale || !forestData.entries.some(row => row.entryId === entryId && !row.manualReturnRegistered)}
              onClick={() => prepareReturn()}>{text.returnReview}</Button>
            <Button variant="secondary" disabled={disabled || forestStale || !forestData.entries.some(row => row.entryId === entryId && row.manualReturnRegistered)}
              onClick={() => prepareReturn(true)}>{text.returnWithdrawalReview}</Button>
            <Field label={text.startCorrectionTarget}><select value={targetStartState} disabled={disabled}
              onChange={event => setTargetStartState(administratorStartCorrectionRequestSchema.shape.targetStartState.parse(event.target.value))}>
              {(["UNMARKED", "STARTED", "REPORTED_NOT_STARTED"] as const).map(state => <option key={state} value={state}>{forestText.reports[state]}</option>)}
            </select></Field>
            <Button variant="secondary" disabled={disabled || forestStale || !forestData.entries.some(row => row.entryId === entryId && row.startState !== targetStartState)}
              onClick={prepareStartCorrection}>{text.startCorrectionReview}</Button>
          </div>
        </details>
        {/* Journal och konfliktgranskning är administratörens; funktionären väljer bara löparen (ADR-0172 beslut 3). */}
        <ForestWatchReport data={forestData} reportedStarts={forestData.reportedStarts} radioPunched={forestData.radioPunched} sortByAge={forestSortByAge} classId={forestClass}
          query={forestQuery} stale={forestStale} disabled={disabled}
          {...functionary ? { onChoose: (id: string) => setEntryId(id) }
            : { onOpenHistory: (id: string) => select(id, true), onReviewConflict: (id: string) => select(id, true, true) }} />
      </>}
      </div>
    </details>
    </section>
    {forestData && <div className={styles.forestPrint} data-forest-print>
      <ForestWatchReport data={forestData} reportedStarts={forestData.reportedStarts} radioPunched={forestData.radioPunched} sortByAge={forestSortByAge} classId={forestClass} query={forestQuery} stale={forestStale} />
    </div>}
  </>;
}

/**
 * Avläsning: incheckningsjournal, konfliktgranskning, genvägen till deltagarkortets Rätta och verktygen för hela tävlingen
 * under Mer (ADR-0191 beslut 1). Funktionären ser bara granskningen av sin egen återkomst eller sitt startläge.
 */
export function DuringRaceFollowUp({ ws }: { ws: Workspace }) {
  const rereadText = useTexts(readoutRereadSv, readoutRereadEn);
  const uninterpretedText = useTexts(uninterpretedReadoutsSv, uninterpretedReadoutsEn);
  const correctionText = useTexts(correctionSv, correctionEn);
  const historyText = useTexts(checkinHistorySv, checkinHistoryEn);
  const reviewText = useTexts(checkinConflictReviewSv, checkinConflictReviewEn);
  const correctionsText = useTexts(raceCorrectionsSv, raceCorrectionsEn);
  const forestText = useTexts(forestWatchSv, forestWatchEn);
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { busy, checkinHistory, checkinHistoryPanel, data, disabled, entryId, functionary, loadCheckinHistory,
    loadConflictReview, pending, raceId, returnAttempt, reviewAttempt, reviewCandidate, reviewConfirmed,
    reviewReason, sent, setReturnAttempt, setReviewCandidate, setReviewConfirmed, setReviewReason, setStartCorrection, startCorrection, submitConflictReview, submitReturn,
    submitStartCorrection, shows, unknown } = ws;
  const reviewRef = useRef<HTMLElement>(null);
  const startCorrectionRef = useRef<HTMLElement>(null);
  const returnAttemptRef = useRef<HTMLElement>(null);
  const reviewOpen = !!(reviewAttempt || reviewCandidate);
  useEffect(() => { if (reviewOpen) reviewRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); }, [reviewOpen]);
  useEffect(() => { if (startCorrection) startCorrectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); }, [startCorrection]);
  useEffect(() => { if (returnAttempt) returnAttemptRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); }, [returnAttempt]);
  return <>
    <section className={styles.workflowGroup} aria-label={text.followUpTitle} hidden={!shows("READOUT")}>
    {(reviewAttempt || reviewCandidate) && <section ref={reviewRef} className={styles.review} aria-label={reviewText.title}>
      <h2>{reviewText.title}</h2><p>{reviewText.adminHelp}</p>
      <AdministratorConflictEvidence candidate={reviewAttempt?.candidate ?? reviewCandidate!} timeZone={data?.timeZone ?? "UTC"} />
      {(reviewAttempt?.candidate ?? reviewCandidate!).source.conflicts.length > 0 && <>
        <label>{reviewText.reason}<textarea maxLength={500} rows={2} disabled={busy || !!reviewAttempt}
          value={reviewAttempt?.request.reason ?? reviewReason} onChange={event => setReviewReason(event.target.value)} /></label>
        <label><input type="checkbox" disabled={busy || !!reviewAttempt} checked={!!reviewAttempt || reviewConfirmed}
          onChange={event => setReviewConfirmed(event.target.checked)} />{reviewText.confirm}</label>
        <button className="primary" type="button" disabled={busy || (!reviewAttempt && (!reviewConfirmed || !reviewReason.trim()))}
          onClick={() => void submitConflictReview()}>{reviewAttempt ? reviewText.retry : reviewText.submit}</button>
      </>}
      {!reviewAttempt && <button type="button" className="secondary" disabled={busy} onClick={() => setReviewCandidate(undefined)}>{text.cancel}</button>}
    </section>}
    {startCorrection && <section ref={startCorrectionRef} className={styles.review} role="alert" aria-label={text.startCorrectionReview}>
      <h3>{text.startCorrectionReview}: {startCorrection.name}</h3>
      <p>{text.startCorrectionConsequence}</p>
      <p>{forestText.reports[startCorrection.request.targetStartState]}</p>
      {unknown && <p>{text.unreachable}</p>}
      <button className="primary" type="button" disabled={busy} onClick={() => void submitStartCorrection(startCorrection)}>{unknown ? text.retry : text.startCorrectionConfirm}</button>
      {!unknown && <button type="button" className="secondary" disabled={busy} onClick={() => { pending.current = undefined; sent.current = false; setStartCorrection(undefined); }}>{text.cancel}</button>}
    </section>}
    {returnAttempt && <section ref={returnAttemptRef} className={styles.review} role="alert" aria-label={returnAttempt.withdraw ? text.returnWithdrawalReview : text.returnReview}>
      <h3>{returnAttempt.withdraw ? text.returnWithdrawalReview : text.returnReview}: {returnAttempt.name}</h3>
      <p>{returnAttempt.withdraw ? text.returnWithdrawalConsequence : text.returnConsequence}</p>
      <p>{forestText.reports[returnAttempt.request.expectedStartState]}</p>
      {unknown && <p>{text.unreachable}</p>}
      <button className="primary" type="button" disabled={busy} onClick={() => void submitReturn(returnAttempt)}>{unknown ? text.retry : returnAttempt.withdraw ? text.returnWithdrawalConfirm : text.returnConfirm}</button>
      {!unknown && <button type="button" className="secondary" disabled={busy} onClick={() => { pending.current = undefined; sent.current = false; setReturnAttempt(undefined); }}>{text.cancel}</button>}
    </section>}
    {/* ADR-0191 beslut 1: en löpares rättelser görs i deltagarkortet; här finns bara vägen dit. */}
    <CorrectionShortcut ws={ws} />
    {/* Verktygen för hela tävlingen (PLAN.md steg 31, 36 och 45) under Mer; bara administratören. */}
    {data && !functionary && <details className={styles.disclosure} id={`readout-more-${raceId}`}>
      <summary>{correctionText.readoutMore}</summary>
      <div className={styles.disclosureBody}>
      <p className={styles.workflowHelp}>{correctionText.readoutMoreHelp}</p>
      <details ref={checkinHistoryPanel} className={styles.disclosure}>
        <summary>{historyText.title}</summary>
        <div className={styles.disclosureBody}>
        <p className={styles.workflowHelp}>{historyText.help}</p>
        <p><strong>{data?.entries.find(entry => entry.id === entryId)?.displayName ?? historyText.choose}</strong></p>
        <div className={styles.actions}>
          <Button variant="secondary" disabled={disabled || !entryId} onClick={() => void loadCheckinHistory()}>{historyText.latest}</Button>
          <Button variant="secondary" disabled={disabled || !entryId} onClick={() => void loadConflictReview()}>{reviewText.load}</Button>
        </div>
        {checkinHistory?.entryId === entryId && <section aria-label={historyText.title}>
          <CheckinHistoryTable data={checkinHistory} timeZone={data?.timeZone ?? "UTC"} />
          {checkinHistory.nextCursor && <Button variant="secondary" disabled={disabled} onClick={() => void loadCheckinHistory(checkinHistory.nextCursor!)}>{historyText.older}</Button>}
        </section>}
        </div>
      </details>
      <Section id={`race-corrections-${raceId}`} title={correctionsText.title} help={correctionsText.help}>
        <RaceCorrectionsPanel raceId={raceId} onChanged={ws.reloadQuietly} />
      </Section>
      <Section id={`readout-reread-${raceId}`} title={rereadText.title}>
        <ReadoutRereadPanel raceId={raceId} onChanged={ws.reloadQuietly} />
      </Section>
      <Section id={`uninterpreted-readouts-${raceId}`} title={uninterpretedText.title}>
        <UninterpretedReadoutsPanel raceId={raceId} timeZone={data.timeZone} onChanged={ws.reloadQuietly} />
      </Section>
      </div>
    </details>}
    </section>
  </>;
}
