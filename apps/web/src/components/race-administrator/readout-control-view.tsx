"use client";

import { publicResultEn, publicResultSv } from "../../i18n/public-en";
import { useEffect, useRef, useState } from "react";
import { raceAdministratorEn } from "../../i18n/workspace-admin-en";
import { useLanguage, useTexts } from "../language-provider";
import styles from "./readout-control.module.css";
import workspaceStyles from "../race-administrator-workspace.module.css";
import { raceAdministratorSv } from "../../i18n/race-administrator-sv";
import { courseVariantsSv } from "../../i18n/course-variants-sv";
import { courseVariantsEn } from "../../i18n/workspace-tools-en";
import { formatClockTime } from "../../lib/clock-time";
import { recentDay } from "../../lib/human-date";
import { inRaceDay, raceDayStarted } from "@o-tid/domain";
import { awaitingStart, inForest, mispunchedEntries } from "../../lib/section-status";
import { resultDuration } from "./types";
import { entryVariant, fittingVariant, hasResult, linkReview, orderUnknownReadoutEntries, type EntryResult } from "./unknown-readout-choice";
import type { Workspace } from "./workspace-state";
import { RelayControl } from "./relay-panels";
import { Button, Disclosure, Facts, LiveBadge, Notice, NowBadge, Status, type StatusTone } from "../ui";
import { workspaceFacts } from "./shell";

/**
 * Tävlingsdagens kontrollvy (ADR-0169 beslut 4): öppna avläsningen, kvar i skogen, okända brickor,
 * felstämplade att titta på och senaste avläsningar på en skärm.
 */
export function ReadoutControlView({ ws }: { ws: Workspace }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { authenticated, busy, data, disabled, forestData, forestStale, functionary, loadRaceDayAttention, operation, pending, profile, raceId,
    openCorrection, setEntryId, setForestOpen, shows, unknownReadoutAttempt, workflowLocked } = ws;
  // PLAN.md steg 24: läget läses in av sig självt när steget visas (en gång; sedan finns Uppdatera).
  const attempted = useRef(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const visible = shows("READOUT");
  useEffect(() => {
    if (!visible || !authenticated || !data || busy || operation.current || pending.current || forestData || attempted.current) return;
    attempted.current = true;
    void loadRaceDayAttention();
  }, [visible, authenticated, data, busy, forestData]);
  useEffect(() => {
    if (!autoRefresh || !visible || !authenticated) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (busy || operation.current || pending.current || unknownReadoutAttempt || workflowLocked) return;
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && active.closest(`#unknown-readout-${raceId}`)) return;
      void loadRaceDayAttention();
    }, 15_000);
    return () => clearInterval(timer);
  }, [autoRefresh, visible, authenticated, busy, unknownReadoutAttempt, workflowLocked, raceId]);
  const notLoaded = busy || !attempted.current ? text.controlNotLoaded : text.controlLoadFailed;
  const remaining = forestData ? inForest(forestData.entries, forestData) : undefined;
  const awaiting = forestData ? awaitingStart(forestData.entries, forestData).length : 0;
  const notStarted = forestData !== undefined && !raceDayStarted(forestData.raceDate, forestData.timeZone, new Date());
  const conflicts = forestData?.entries.filter(row => row.forestState === "CONFLICT").length ?? 0;
  const hhmm = (instant: string, timeZone: string) => formatClockTime(instant, timeZone).slice(0, 5).replace(":", ".");
  const ongoing = !!forestData && !notStarted && inRaceDay(new Date(), forestData.raceDate, forestData.timeZone);
  const counted = workspaceFacts(ws);
  const unknownCount = ws.unknownReadoutCandidate?.readouts.length;
  const mispunched = data ? mispunchedEntries(data).length : 0;
  // Steg F7 (C04, C08): Pågår och uppdaterad som märken, rubriken, Speaker och avläsningen (vyns huvudknapp) till höger, läget i en
  // definitionsruta och sedan senaste avläsningarna, okända brickor, kvar i skogen och felstämplade som avsnitt.
  return <section className={styles.control} aria-label={text.controlTitle}>
    <div className={styles.controlHeader}>
      <div className={styles.controlTitle}>
        {(ongoing || forestData) && <p className={styles.badges}>
          {ongoing && <NowBadge>{text.controlOngoing}</NowBadge>}
          {forestData && <LiveBadge><span data-testid="control-read-at">{text.controlReadAt(hhmm(forestData.generatedAt, forestData.timeZone))}</span></LiveBadge>}
        </p>}
        <h2 id={`control-${raceId}`}>{text.controlHeading}</h2>
        <p className={workspaceStyles.workflowHelp}>{text.openReadoutHelp}</p>
      </div>
      <div className={styles.controlActions}>
        {profile.features.speaker && <a className={styles.lineLink} href={`/admin/${raceId}/speaker`} target="_blank" rel="noopener">
          {text.controlSpeaker}</a>}
        <a className={styles.openReadout} href={`/admin/${raceId}/readout`} target="_blank" rel="noopener">{text.openReadout}</a>
      </div>
    </div>
    <Facts columns={4} label={text.controlTitle} items={[
      { key: "forest", label: text.controlForest, value: <span data-testid="in-forest-count">{remaining ? remaining.length : "–"}</span> },
      { key: "read", label: text.controlReadOut, value: counted ? counted.readOut : "–" },
      { key: "unknown", label: text.controlUnknown, value: <span className={unknownCount ? styles.factAttention : undefined} data-testid="unknown-count">{unknownCount ?? "–"}</span> },
      { key: "mp", label: text.controlMispunched, value: <span className={mispunched ? styles.factError : undefined}>{mispunched}</span> }]} />
    <div className={styles.controlTools}>
      <a href={`/admin/${raceId}/stations`}>{text.openStations}</a>
      <Button variant="quiet" disabled={busy || workflowLocked} onClick={() => void loadRaceDayAttention()}>{text.controlRefresh}</Button>
      <label className={styles.autoRefresh}><input type="checkbox" checked={autoRefresh} disabled={workflowLocked}
        onChange={event => setAutoRefresh(event.target.checked)} data-testid="control-auto-refresh" />{text.controlAutoRefresh}</label>
    </div>
    <section className={styles.controlCard} aria-labelledby={`control-latest-${raceId}`}>
      <h3 id={`control-latest-${raceId}`}>{text.controlLatest}</h3>
      <LatestReadouts ws={ws} />
    </section>
    <UnknownCards ws={ws} />
    <section className={styles.controlCard} aria-labelledby={`control-forest-${raceId}`}>
      <h3 id={`control-forest-${raceId}`}>{text.controlForest}</h3>
      {!remaining ? <p role="status">{notLoaded}</p> : <>
        {forestStale && <Notice tone="attention" role="status">{text.controlStale}</Notice>}
        {conflicts > 0 && <Notice tone="attention">{text.controlConflicts(conflicts)}</Notice>}
        {notStarted ? <p data-testid="in-forest-not-started">{text.controlForestNotStarted}</p>
          : remaining.length === 0 ? awaiting === 0 && <p>{text.controlForestEmpty}</p> : <ul className={styles.controlList}>
          {remaining.map(row => <li key={row.entryId} className={styles.controlRowAction}>
            <span><strong>{row.displayName}</strong>
              <span>{[row.organisationName ?? text.none, row.className,
                row.cardNumber ? `${text.rosterCard} ${row.cardNumber}` : text.rosterNoActiveCard].join(" · ")}</span></span>
            {/* Steg 35: deltagarkortet direkt ur kvar i skogen; funktionären hoppar direkt till manuell återkomst. */}
            {functionary
              ? <Button variant="quiet" disabled={disabled} aria-label={text.controlReturnFor(row.displayName)}
                onClick={() => {
                  setEntryId(row.entryId);
                  setForestOpen(true);
                  requestAnimationFrame(() => {
                    const details = document.getElementById(`forest-return-${raceId}`);
                    if (details instanceof HTMLDetailsElement) details.open = true;
                    details?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
                  });
                }}>{text.controlReturn}</Button>
              : <Button variant="quiet" disabled={disabled} aria-label={text.controlOpenFor(row.displayName)}
                onClick={() => openCorrection(row.entryId)}>{text.controlOpen}</Button>}
          </li>)}
        </ul>}
        {!notStarted && awaiting > 0 && <p data-testid="awaiting-start-count">{text.controlAwaitingStart(awaiting)}</p>}
      </>}
    </section>
    {profile.features.relay && <RelayControl ws={ws} />}
    <section className={styles.controlCard} aria-labelledby={`control-mp-${raceId}`}>
      <MispunchedList ws={ws} />
    </section>
  </section>;
}

/** Felstämplade att titta på, med "Öppna" till deltagarkortet. Visas i kontrollvyn och under Resultat. */
export function MispunchedList({ ws }: { ws: Workspace }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { classNames, data, disabled, functionary, raceId, openCorrection } = ws;
  const rows = data ? mispunchedEntries(data) : [];
  return <>
    <h3 id={`control-mp-${raceId}`}>{text.controlMispunched}</h3>
    {rows.length === 0 ? <p>{text.controlMispunchedNone}</p> : <ul className={styles.controlList}>
      {rows.map(entry => <li key={entry.id} className={styles.controlRowAction}>
        <span><strong>{entry.displayName}</strong>
          <span>{[entry.organisationName ?? text.none, classNames.get(entry.classId)].join(" · ")}</span></span>
        {/* Deltagarkortet är administratörens; funktionären ser bara listan (ADR-0172 beslut 3). */}
        {!functionary && <Button variant="quiet" disabled={disabled} aria-label={text.controlOpenFor(entry.displayName)}
          onClick={() => openCorrection(entry.id)}>{text.controlOpen}</Button>}
      </li>)}
    </ul>}
  </>;
}

function LatestReadouts({ ws }: { ws: Workspace }) {
  const resultText = useTexts(publicResultSv, publicResultEn);
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const language = useLanguage();
  const { latestReadouts } = ws;
  if (!latestReadouts) return <p>{text.controlNotLoaded}</p>;
  if (latestReadouts.rows.length === 0) return <p>{text.controlLatestNone}</p>;
  const tone = (status: string): StatusTone => status === "OK" ? "ok" : status === "MP" || status === "DSQ" ? "error" : "neutral";
  const now = new Date();
  // Steg F7 (C04): tabell med tid, namn, klass, sluttid och beskedet med tecken och ord; i telefonen (C08) en tät rad per avläsning.
  return <table className={styles.latestTable}>
    <thead><tr><th scope="col">{text.controlLatestTime}</th><th scope="col">{text.controlLatestName}</th>
      <th scope="col">{text.controlLatestClass}</th><th scope="col">{text.controlLatestElapsed}</th><th scope="col">{text.controlLatestVerdict}</th></tr></thead>
    <tbody>{latestReadouts.rows.slice(0, 10).map(row => {
      const result = row.state === "ACTIVE_RESULT" ? row.result : undefined;
      const elapsed = result && "elapsedMs" in result && result.elapsedMs !== undefined ? resultDuration(result.elapsedMs) : "–";
      // En rad från en annan dag (ej start anmäld i förväg, en avläsning dagen före) får datumet före klockslaget.
      const day = recentDay(row.registeredAt, language, latestReadouts.timeZone, now);
      return <tr key={`${row.slot}-${row.selectedRevision}`}>
        <td className={styles.latestTime}><time dateTime={row.registeredAt}>
          {day.kind === "yesterday" && <span className={styles.latestDay} data-testid="latest-day">{text.controlLatestYesterday}</span>}
          {day.kind === "date" && <span className={styles.latestDay} data-testid="latest-day">{day.text}</span>}
          {formatClockTime(row.registeredAt, latestReadouts.timeZone).slice(0, 5).replace(":", ".")}</time></td>
        <th scope="row">{row.givenName} {row.familyName}</th>
        <td className={styles.latestClass}>{row.className}</td>
        <td className={styles.latestElapsed}>{elapsed}</td>
        <td className={styles.latestVerdict}>{result ? <Status tone={tone(result.status)}>{resultText.statusLabels[result.status]}</Status>
          : <Status tone="attention">{text.noActiveResult}</Status>}</td>
      </tr>;
    })}</tbody>
  </table>;
}

/**
 * Okända brickor: antal och kopplingen till befintlig deltagare eller direktanmälan, direkt i vyn.
 * Funktionären direktanmäler bara (ADR-0172 beslut 3).
 */
function UnknownCards({ ws }: { ws: Workspace }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const resultText = useTexts(publicResultSv, publicResultEn);
  const variantText = useTexts(courseVariantsSv, courseVariantsEn);
  const resultLabel = (result: EntryResult) => [resultText.statusLabels[result.status],
    result.elapsedMs !== undefined ? resultDuration(result.elapsedMs) : ""].filter(Boolean).join(" ");
  // Användartestet 2026-11-12: att ersätta ett resultat kräver ett eget kryss, som nollställs för varje ny granskning.
  const [replaceConsent, setReplaceConsent] = useState(false);
  const attemptId = ws.unknownReadoutAttempt?.request.requestId;
  useEffect(() => setReplaceConsent(false), [attemptId]);
  const { busy, data, functionary, inspectUnknownReadoutResolution, pending, raceId, sent, setUnknownReadoutAttempt,
    setUnknownReadoutClassId, setUnknownReadoutEntryId, setUnknownReadoutFamilyName, setUnknownReadoutGivenName,
    setUnknownReadoutId, setUnknownReadoutOrganisationName, setUnknownReadoutTarget, submitUnknownReadoutResolution,
    unknownReadoutAttempt, unknownReadoutCandidate, unknownReadoutClassId, unknownReadoutEntryId, unknownReadoutError,
    unknownReadoutFamilyName, unknownReadoutGivenName, unknownReadoutId, unknownReadoutOrganisationName,
    unknownReadoutTarget } = ws;
  const timeZone = data?.timeZone ?? "UTC";
  const readoutTime = (value: string | null) => value ? formatClockTime(value, timeZone) : "–";
  const review = unknownReadoutAttempt ? linkReview(unknownReadoutAttempt.candidate, unknownReadoutAttempt.request) : undefined;
  return <section className={styles.controlCard} id={`unknown-readout-${raceId}`} aria-labelledby={`control-unknown-${raceId}`}>
    <h3 id={`control-unknown-${raceId}`}>{text.controlUnknown}</h3>
    {!unknownReadoutCandidate && !unknownReadoutAttempt && <p>{text.controlNotLoaded}</p>}
    {unknownReadoutCandidate && !unknownReadoutAttempt && (unknownReadoutCandidate.readouts.length === 0
      ? <p>{text.unknownReadoutNone}</p> : <div className={styles.controlForm}>
        <p className={workspaceStyles.workflowHelp}>{functionary ? text.unknownReadoutHelpFunctionary : text.unknownReadoutHelp}</p>
        <label>{text.unknownReadoutSelect}<select value={unknownReadoutId} disabled={busy}
          onChange={event => setUnknownReadoutId(event.target.value)}>
          {unknownReadoutCandidate.readouts.map(readout => <option key={readout.id} value={readout.id}>
            {/* Ägaren 2026-12-09: avläsningstid och antal stämplingar skiljer provstämplingar från en riktig löpning. */}
            {text.rosterCard} {readout.cardNumber} · {readoutTime(readout.readAt)}
            {readout.punchCount !== undefined ? ` · ${text.unknownReadoutPunches(readout.punchCount)}` : ""}
            {readout.alreadyReadOutBy ? ` · ${text.unknownReadoutAlreadyShort(readout.alreadyReadOutBy.name)}` : ""}
          </option>)}
        </select></label>
        {!functionary && <DismissActions ws={ws} />}
        {(() => {
          // Fel D: klassen och varianten som stämplingarna passar, som i avläsningsvyn.
          const fits = (unknownReadoutCandidate.readouts.find(readout => readout.id === unknownReadoutId)?.fits ?? []).filter(fit => fit.ok);
          return fits.length > 0 ? <p data-testid="unknown-readout-fits">{text.unknownReadoutFits(fits.slice(0, 4).map(fit => {
            const name = unknownReadoutCandidate.classes.find(raceClass => raceClass.id === fit.classId)?.name ?? "";
            const code = fittingVariant(unknownReadoutCandidate, unknownReadoutId, fit.classId);
            return code ? text.unknownReadoutFitVariant(name, code) : name;
          }))}</p> : null;
        })()}
        {(() => {
          const already = unknownReadoutCandidate.readouts.find(readout => readout.id === unknownReadoutId)?.alreadyReadOutBy;
          return already ? <p className={workspaceStyles.warning} role="note" data-testid="unknown-already-read">
            {text.unknownReadoutAlready(already.name)}</p> : null;
        })()}
        {!functionary && <label>{text.unknownReadoutTarget}<select value={unknownReadoutTarget} disabled={busy}
          onChange={event => setUnknownReadoutTarget(event.target.value === "NEW_ENTRY" ? "NEW_ENTRY" : "EXISTING_ENTRY")}>
          <option value="EXISTING_ENTRY">{text.unknownReadoutExisting}</option><option value="NEW_ENTRY">{text.unknownReadoutNew}</option>
        </select></label>}
        {unknownReadoutTarget === "EXISTING_ENTRY" && !functionary ? <label>{text.unknownReadoutEntry}<select value={unknownReadoutEntryId} disabled={busy}
          onChange={event => setUnknownReadoutEntryId(event.target.value)}>
          <option value="">{text.chooseParticipant}</option>
          {orderUnknownReadoutEntries(unknownReadoutCandidate, unknownReadoutId).map(entry => {
            const variant = entryVariant(unknownReadoutCandidate, unknownReadoutId, entry);
            return <option key={entry.id} value={entry.id}>
              {entry.familyName}, {entry.givenName} · {unknownReadoutCandidate.classes.find(raceClass => raceClass.id === entry.classId)?.name ?? ""}{entry.activeAssignment ? ` · ${text.rosterCard} ${entry.activeAssignment.cardNumber}` : ""}
              {variant ? ` · ${text.unknownReadoutVariant(variant.code, variant.same)}` : ""}
              {hasResult(entry) ? ` · ${text.unknownReadoutHasResult(entry.latestResult ? resultLabel(entry.latestResult) : "")}` : ""}
            </option>;
          })}
        </select></label> : <>
          <label>{text.unknownReadoutNewClass}<select value={unknownReadoutClassId} disabled={busy}
            onChange={event => setUnknownReadoutClassId(event.target.value)}><option value="">{text.chooseClass}</option>
            {unknownReadoutCandidate.classes.filter(raceClass => !data?.classes.some(row => row.id === raceClass.id &&
              row.relayLegCount !== undefined)).map(raceClass => <option key={raceClass.id} value={raceClass.id}>
              {raceClass.name} · {raceClass.entryCount}{raceClass.maxEntries === null ? "" : `/${raceClass.maxEntries}`}
            </option>)}
          </select></label>
          <label>{text.unknownReadoutGivenName}<input value={unknownReadoutGivenName} maxLength={160} disabled={busy}
            onChange={event => setUnknownReadoutGivenName(event.target.value)} required /></label>
          <label>{text.unknownReadoutFamilyName}<input value={unknownReadoutFamilyName} maxLength={160} disabled={busy}
            onChange={event => setUnknownReadoutFamilyName(event.target.value)} required /></label>
          <label>{text.unknownReadoutOrganisation}<input value={unknownReadoutOrganisationName} maxLength={200} disabled={busy}
            onChange={event => setUnknownReadoutOrganisationName(event.target.value)} /></label>
        </>}
        <p>{text.unknownReadoutConsequence}</p>
        <div><Button disabled={busy || !!unknownReadoutAttempt} onClick={inspectUnknownReadoutResolution}>{text.unknownReadoutInspect}</Button></div>
      </div>)}
    {unknownReadoutAttempt && <div className={workspaceStyles.review} role="alert" aria-live="polite">
      <h4>{text.unknownReadoutReview}</h4>
      <p><strong>{text.rosterCard}:</strong> {unknownReadoutAttempt.request.cardNumber} · {readoutTime(unknownReadoutAttempt.candidate.readouts
        .find(row => row.id === unknownReadoutAttempt.request.readoutId)?.finishPunchedAt ?? null)}</p>
      {review ? <>
        <p data-testid="unknown-link-entry"><strong>{text.unknownReadoutTarget}:</strong> {review.name} · {review.className}</p>
        <p><strong>{text.unknownReadoutCurrentCard}:</strong> {review.cardBefore ?? text.unknownReadoutNoCard} · <strong>
          {text.unknownReadoutCurrentResult}:</strong> {review.result ? resultLabel(review.result) : review.replacesResult ? "–" : text.unknownReadoutNoResult}</p>
        {review.replacesResult ? <p className={workspaceStyles.warning} role="note" data-testid="unknown-link-replaces">
          {"! "}{text.unknownReadoutReplaceWarning(review.name, review.result ? resultLabel(review.result) : "–", review.cardBefore, review.cardAfter)}</p>
          : review.changesCard ? <p className={workspaceStyles.warning} role="note" data-testid="unknown-link-card">
            {"! "}{text.unknownReadoutCardWarning(review.name, review.cardBefore!, review.cardAfter)}</p> : null}
        {review.variantChange && <p className={workspaceStyles.warning} role="note" data-testid="unknown-link-variant">
          {"! "}{variantText.linkedVariant(review.variantChange.assignedCode, review.variantChange.fittingCode)}</p>}
        {review.replacesResult && <label><input type="checkbox" checked={replaceConsent} disabled={busy}
          onChange={event => setReplaceConsent(event.target.checked)} /> {text.unknownReadoutReplaceConsent}</label>}
      </> : <p><strong>{text.unknownReadoutTarget}:</strong> {unknownReadoutAttempt.request.target === "NEW_ENTRY"
        ? `${unknownReadoutAttempt.request.familyName}, ${unknownReadoutAttempt.request.givenName}` : text.unknownReadoutExisting}</p>}
      <p>{text.unknownReadoutConsequence}</p>
      <div className={workspaceStyles.actions}>
        <Button variant="primary" disabled={busy || (review?.replacesResult === true && !replaceConsent)}
          onClick={() => void submitUnknownReadoutResolution(unknownReadoutAttempt, review?.replacesResult === true && replaceConsent)}>
          {review?.replacesResult ? text.unknownReadoutConfirmReplace : review?.changesCard ? text.unknownReadoutConfirmCard
            : text.unknownReadoutConfirm}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => { pending.current = undefined; sent.current = false; setUnknownReadoutAttempt(undefined); }}>{text.unknownReadoutEdit}</Button>
      </div>
    </div>}
    {unknownReadoutError && <Notice tone="error" role="alert">{unknownReadoutError}</Notice>}
    {!functionary && !unknownReadoutAttempt && <DismissedReadouts ws={ws} />}
  </section>;
}

/** Ägaren 2026-12-09: «Inte en löpare – avfärda» för den valda avläsningen eller alla med samma bricka. */
function DismissActions({ ws }: { ws: Workspace }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { busy, dismissUnknownReadouts, unknownReadoutCandidate, unknownReadoutId } = ws;
  const chosen = unknownReadoutCandidate?.readouts.find(readout => readout.id === unknownReadoutId);
  if (!unknownReadoutCandidate || !chosen) return null;
  const sameCard = unknownReadoutCandidate.readouts.filter(readout => readout.cardNumber === chosen.cardNumber).map(readout => readout.id);
  return <div data-testid="unknown-readout-dismiss">
    <p className={workspaceStyles.workflowHelp}>{text.unknownReadoutDismissHelp}</p>
    <div className={workspaceStyles.actions}>
      <Button variant="secondary" disabled={busy} onClick={() => void dismissUnknownReadouts([chosen.id], "DISMISS")}>
        {text.unknownReadoutDismiss}</Button>
      {sameCard.length > 1 && <Button variant="secondary" disabled={busy}
        onClick={() => void dismissUnknownReadouts(sameCard, "DISMISS")}>{text.unknownReadoutDismissCard(chosen.cardNumber, sameCard.length)}</Button>}
    </div>
  </div>;
}

/** Avfärdade avläsningar, hopfällt, med «Ångra» per avläsning. */
function DismissedReadouts({ ws }: { ws: Workspace }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { busy, data, dismissUnknownReadouts, unknownReadoutCandidate } = ws;
  const rows = unknownReadoutCandidate?.dismissed ?? [];
  if (rows.length === 0) return null;
  const timeZone = data?.timeZone ?? "UTC";
  const hhmm = (value: string) => formatClockTime(value, timeZone).slice(0, 5);
  return <Disclosure summary={text.unknownReadoutDismissedTitle(rows.length)}>
    <ul className={styles.controlList} data-testid="unknown-readout-dismissed">
      {rows.map(row => <li key={row.id} className={styles.controlRowAction}>
        <span><strong>{text.rosterCard} {row.cardNumber}</strong>
          <span>{[formatClockTime(row.readAt, timeZone), text.unknownReadoutPunches(row.punchCount),
            text.unknownReadoutDismissedBy(hhmm(row.dismissedAt), row.dismissedByName)].join(" · ")}</span></span>
        <Button variant="quiet" disabled={busy} onClick={() => void dismissUnknownReadouts([row.id], "UNDO")}>{text.unknownReadoutUndo}</Button>
      </li>)}
    </ul>
  </Disclosure>;
}
