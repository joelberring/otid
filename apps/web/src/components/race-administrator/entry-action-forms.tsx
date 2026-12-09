"use client";

import { useEffect, useState } from "react";
import { raceAdministratorEn } from "../../i18n/workspace-admin-en";
import { useTexts } from "../language-provider";
import type { RunnerSuggestion } from "@o-tid/contracts";
import styles from "../race-administrator-workspace.module.css";
import { raceAdministratorSv } from "../../i18n/race-administrator-sv";
import { publicResultEn, publicResultSv } from "../../i18n/public-en";
import { resultDuration } from "./types";
import { paidOnSiteSv } from "../../i18n/paid-on-site-sv";
import { paidOnSiteEn } from "../../i18n/paid-on-site-en";
import { formatClockTime, parseRaceClockNear, startReference } from "../../lib/clock-time";
import { TargetClassStartTimes } from "../target-class-start-times";
import { Button, Field, Notice } from "../ui";
import type { Workspace } from "./workspace-state";
import { runnerSuggestionLabel, useRunnerSuggestions } from "./runner-suggestions";

/** Deltagaråtgärder: byt klass, bricka och hyrbricka, starttid och identitet. */
export function EntryActionForms({ ws }: { ws: Workspace }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { action, busy, cardAttempt, cardSwap, setCardSwap, prepareCardSwap, data, disabled, familyName, givenName, identityAttempt,
    identityMatches, loadIdentity, newCard, organisationName,
    pending, prepareCard, prepareIdentity, prepareRental,
    prepareRentalReturn, prepareRentalReuse, prepareTime, rentalAttempt, rentalReturnAttempt,
    rentalReuseAttempt, rentalReuseSourceId, returnedRentalSources, selected, selectedClass,
    sent, setFamilyName, setGivenName, setMessage, setNewCard, setOrganisationName, setRentalReuseSourceId,
    setStartClock, setTimeAttempt, startClock, submitCard, submitIdentity, submitRental, submitRentalReturn,
    submitRentalReuse, submitTime, timeAttempt, unknown } = ws;
  return <>
    {action === "TRANSFER" && <TransferForm ws={ws} />}
    {action === "CARD" && <section className={styles.workspace} aria-label={text.cardTitle}>
      <h2>{text.cardTitle}</h2>
      {cardAttempt && unknown ? <div className={styles.review} role="alert"><h2>{text.cardReview}</h2>
        <p>{cardAttempt.displayName}</p>
        <p>{text.currentCard}: {cardAttempt.request.expectedAssignment?.cardNumber ?? text.noCard} → <strong>{cardAttempt.request.cardNumber}</strong></p>
        <p>{text.resultImpact}</p><p>{text.unreachable}</p>
        <button disabled={busy} onClick={() => void submitCard(cardAttempt)}>{text.retry}</button>
      </div> : rentalAttempt && unknown ? <div className={styles.review} role="alert"><h2>{text.rentalReview}</h2>
        <p>{rentalAttempt.displayName} · {rentalAttempt.request.expectedAssignment.cardNumber}</p>
        <p><strong>{rentalAttempt.request.isRental ? text.rentalMarkConsequence : text.rentalUnmarkConsequence}</strong></p>
        <p>{text.unreachable}</p>
        <button disabled={busy} onClick={() => void submitRental(rentalAttempt)}>{text.retry}</button>
      </div> : rentalReturnAttempt && unknown ? <div className={styles.review} role="alert"><h2>{text.rentalReturnReview}</h2>
        <p>{rentalReturnAttempt.displayName} · {rentalReturnAttempt.request.expectedAssignment.cardNumber}</p>
        <p><strong>{rentalReturnAttempt.request.rentalReturned ? text.rentalReturnConsequence : text.rentalReturnCorrectionConsequence}</strong></p>
        <p>{text.unreachable}</p>
        <button disabled={busy} onClick={() => void submitRentalReturn(rentalReturnAttempt)}>{text.retry}</button>
      </div> : rentalReuseAttempt && unknown ? <div className={styles.review} role="alert"><h2>{text.rentalReuseReview}</h2>
        <p>{text.rentalReuseSource}: {rentalReuseAttempt.sourceDisplayName} · {rentalReuseAttempt.request.source.assignment.cardNumber}</p>
        <p>{text.rentalReuseTarget}: <strong>{rentalReuseAttempt.displayName}</strong></p>
        <p><strong>{text.rentalReuseConsequence}</strong></p>
        <p>{text.unreachable}</p>
        <button disabled={busy} onClick={() => void submitRentalReuse(rentalReuseAttempt)}>{text.retry}</button>
      </div> : selected?.multipleActiveAssignments ? <p role="alert">{text.multipleCards}</p> : selected && <div className={styles.workspace}>
        <p>{text.rentalState}: <strong>{selected.activeAssignment?.isRental ? text.rental : text.notRental}</strong></p>
        <button type="button" className="secondary" disabled={disabled || !selected.activeAssignment} onClick={prepareRental}>
          {selected.activeAssignment?.isRental ? text.rentalUnmark : text.rentalMark}
        </button>
        {selected.activeAssignment?.isRental && <>
          <p>{text.rentalReturnState}: <strong>{selected.activeAssignment.rentalReturned ? text.rentalReturned : text.rentalOutstanding}</strong></p>
          <button type="button" className="secondary" disabled={disabled} onClick={prepareRentalReturn}>
            {selected.activeAssignment.rentalReturned ? text.rentalReturnCorrect : text.rentalReturnMark}
          </button>
        </>}
        {!selected.activeAssignment && <>
          <p>{text.rentalNeedsCard}</p>
          <form className={styles.workspace} noValidate onSubmit={prepareRentalReuse}>
            <label htmlFor="returned-rental-card">{text.rentalReuseCard}</label>
            <select id="returned-rental-card" value={rentalReuseSourceId} disabled={disabled}
              onChange={(event) => setRentalReuseSourceId(event.target.value)}>
              <option value="">{text.rentalReuseChoose}</option>
              {returnedRentalSources.map((entry) => <option key={entry.activeAssignment!.id} value={entry.activeAssignment!.id}>
                {entry.activeAssignment!.cardNumber} · {entry.displayName}
              </option>)}
            </select>
            {returnedRentalSources.length === 0 ? <p>{text.rentalReuseNone}</p> : <>
              <p>{text.rentalReuseHelp}</p>
              <button disabled={disabled || !rentalReuseSourceId}>{text.rentalReuseInspect}</button>
            </>}
          </form>
        </>}
        {cardSwap && cardSwap.entryId === selected.id && <div className={styles.review} role="alert" data-testid="card-swap">
          <p>{text.cardInUse(cardSwap.cardNumber, cardSwap.holder.displayName, cardSwap.holder.className, cardSwap.canSwap)}</p>
          {cardSwap.canSwap && <button className="primary" type="button" disabled={disabled} onClick={prepareCardSwap}>
            {text.cardSwapButton(cardSwap.holder.displayName)}</button>}
          <button type="button" className="secondary" disabled={disabled} onClick={() => { setCardSwap(undefined); setMessage(""); }}>
            {text.cardSwapCancel}</button>
        </div>}
        <form className={styles.workspace} noValidate onSubmit={prepareCard}>
        <p>{text.currentCard}: <strong>{selected.activeAssignment?.cardNumber ?? text.noCard}</strong></p>
        <div className={styles.cardFields}>
          <label>{text.newCard}<input type="text" inputMode="numeric" autoComplete="off" spellCheck={false}
            value={newCard} required disabled={disabled} onChange={(event) => setNewCard(event.target.value)} /></label>
          <button disabled={disabled || !newCard.trim()}>{text.cardInspect}</button>
        </div>
        <p>{text.cardHelp}</p>
        </form>
      </div>}
      {!selected && !cardAttempt && !rentalAttempt && !rentalReturnAttempt && !rentalReuseAttempt && <p>{text.chooseParticipant}</p>}
    </section>}
    {action === "TIME" && <section className={styles.workspace} aria-label={text.timeTitle}>
      <h2>{text.timeTitle}</h2>
      {timeAttempt ? <div className={styles.review} role="alert"><h2>{text.timeReview}</h2>
        <p>{timeAttempt.displayName}</p>
        <p>{text.previousTime}: {timeAttempt.request.expectedFixedStartTime === null ? text.noFixedTime : formatClockTime(timeAttempt.request.expectedFixedStartTime, timeAttempt.timeZone)}</p>
        <p>{text.newTime}: <strong>{formatClockTime(timeAttempt.request.fixedStartTime, timeAttempt.timeZone)}</strong></p>
        <p>{text.resultImpact}</p>{unknown && <p>{text.unreachable}</p>}
        <button className="primary" disabled={busy} onClick={() => void submitTime(timeAttempt)}>{unknown ? text.retry : text.timeConfirm}</button>
        {!unknown && <button className="secondary" disabled={busy} onClick={() => {
          pending.current = undefined; sent.current = false; setTimeAttempt(undefined);
        }}>{text.cancel}</button>}
      </div> : selected && selectedClass?.startRule === "FIXED" && data ? <form className={styles.workspace} noValidate onSubmit={prepareTime}>
        <p>{text.previousTime}: {selected.fixedStartTime === null ? text.noFixedTime : formatClockTime(selected.fixedStartTime, data.timeZone)}</p>
        <div className={styles.timeFields}>
          <label>{text.startClock}<input type="text" inputMode="numeric" autoComplete="off" placeholder="18:30" value={startClock} required disabled={disabled} onChange={(event) => setStartClock(event.target.value)} /></label>
        </div>
        <p>{text.timeHelpOnly}</p><p>{text.resultImpact}</p>
        <button disabled={disabled}>{text.timeInspect}</button>
      </form> : <p>{selected ? text.timePunch : text.chooseParticipant}</p>}
    </section>}
    {action === "IDENTITY" && <section className={styles.workspace} aria-label={text.identityAction}>
      <h2>{text.identityAction}</h2>
      {identityAttempt && unknown ? <div className={styles.review} role="alert"><h2>{text.identityReview}</h2>
        <p>{text.givenName}: {identityAttempt.request.expectedIdentity.givenName} → <strong>{identityAttempt.request.identity.givenName}</strong></p>
        <p>{text.familyName}: {identityAttempt.request.expectedIdentity.familyName} → <strong>{identityAttempt.request.identity.familyName}</strong></p>
        <p>{text.organisation}: {identityAttempt.request.expectedIdentity.organisationName ?? text.none} → <strong>{identityAttempt.request.identity.organisationName ?? text.none}</strong></p>
        <p>{text.identityHelp}</p><p>{text.unreachable}</p>
        <button disabled={busy} onClick={() => void submitIdentity(identityAttempt)}>{text.retry}</button>
      </div> : <>
        {!identityMatches && <button className="secondary" disabled={disabled} onClick={() => void loadIdentity()}>{text.identityRefresh}</button>}
        {!selected ? <p>{text.chooseParticipant}</p> : !identityMatches ? <p>{text.identityLoadError}</p> : <form className={styles.workspace} noValidate onSubmit={prepareIdentity}>
          <div className={styles.identityFields}>
            <label>{text.givenName}<input autoComplete="off" value={givenName} required maxLength={160} disabled={disabled} onChange={(event) => setGivenName(event.target.value)} /></label>
            <label>{text.familyName}<input autoComplete="off" value={familyName} required maxLength={160} disabled={disabled} onChange={(event) => setFamilyName(event.target.value)} /></label>
            <label>{text.organisation}<input autoComplete="off" value={organisationName} list="administrator-clubs" disabled={disabled} onChange={(event) => setOrganisationName(event.target.value)} /></label>
          </div>
          <datalist id="administrator-clubs">{[...new Set(data?.entries.map((row) => row.organisationName).filter((name): name is string => name !== null))].sort().map((name) => <option key={name} value={name} />)}</datalist>
          <p>{text.identityHelp}</p><button disabled={disabled}>{text.identityInspect}</button>
        </form>}
      </>}
    </section>}
  </>;
}

/**
 * Ny deltagare i ett steg (PLAN.md steg 24): fyll i och tryck Lägg till (eller Enter). Formuläret står kvar för nästa
 * deltagare och raden under säger vem som lades till. Bara en möjlig dubblett kräver ett val, direkt i formuläret.
 */
export function RegistrationForm({ ws }: { ws: Workspace }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { action, busy, chooseAction, classId, confirmDistinctPerson, data, familyName, givenName, newCard, organisationName,
    prepareRegistration, raceId, registrationAttempt, registrationErrors, registrationForm, registrationSaved, selectRegistrationCandidate,
    sent, setClassId, setConfirmDistinctPerson, setFamilyName, setGivenName, setNewCard, setOrganisationName, setRegistrationAttempt,
    setRegistrationErrors, setRegistrationSaved, setStartClock, startClock, startTimeOptional, submitRegistration, target, targetFull,
    pending, unknown, setRegistrationRunner, setRegistrationClubs, registrationPaid, setRegistrationPaid } = ws;
  const paidText = useTexts(paidOnSiteSv, paidOnSiteEn);
  // PLAN.md steg 29: namnfälten föreslår löpare ur löpardatabasen, klubbfältet klubbar ur Eventor.
  const [typing, setTyping] = useState(false);
  const suggestions = useRunnerSuggestions(raceId, `${givenName} ${familyName}`, organisationName, action === "REGISTRATION" && !!data);
  useEffect(() => { setRegistrationClubs(suggestions.clubs); }, [suggestions.clubs]);
  if (action !== "REGISTRATION") return null;
  const id = `registration-${raceId}`;
  const locked = busy || !!registrationAttempt;
  const duplicates = registrationAttempt && !unknown && !sent.current ? registrationAttempt.candidates.candidates : [];
  const clear = (field: keyof typeof registrationErrors) => {
    if (registrationErrors[field]) setRegistrationErrors({ ...registrationErrors, [field]: undefined });
    if (registrationSaved) setRegistrationSaved("");
  };
  const clubs = [...new Set([...data?.entries.map(row => row.organisationName).filter((name): name is string => name !== null) ?? [],
    ...suggestions.clubs.map(club => club.name)])].sort((left, right) => left.localeCompare(right, "sv"));
  const runners = typing ? suggestions.runners : [];
  const choose = (runner: RunnerSuggestion) => {
    setGivenName(runner.givenName); setFamilyName(runner.familyName); setOrganisationName(runner.club ?? "");
    if (!newCard.trim() && runner.cards[0]) setNewCard(runner.cards[0]);
    setRegistrationRunner(runner); setTyping(false); clear("givenName"); clear("familyName");
  };
  return <section className={styles.workspace} aria-labelledby={`${id}-title`}>
    <div className={styles.inlineFormHead}>
      <h2 id={`${id}-title`}>{text.registrationTitle}</h2>
      <Button variant="quiet" disabled={locked} onClick={() => chooseAction("INFO")}>{text.registrationClose}</Button>
    </div>
    {!data ? <p>{text.error}</p> : <form ref={registrationForm} className={styles.registrationForm} noValidate
      onSubmit={event => void prepareRegistration(event)}>
      <Field label={text.registrationClass} error={registrationErrors.classId}
        help={target ? text.classFacts(target.entryCount, target.maxEntries, target.startRule === "FIXED" ? text.fixed : text.punch) : undefined}>
        <select value={classId} disabled={locked} onChange={event => { setClassId(event.target.value); setStartClock(""); clear("classId"); }}>
          <option value="">{text.chooseClass}</option>
          {data.classes.filter(row => row.relayLegCount === undefined).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></Field>
      <div className={styles.identityFields}>
        <Field label={text.givenName} error={registrationErrors.givenName}><input name="givenName" value={givenName} maxLength={160}
          autoComplete="off" disabled={locked} onChange={event => { setGivenName(event.target.value); setTyping(true); clear("givenName"); }} /></Field>
        <Field label={text.familyName} error={registrationErrors.familyName}><input name="familyName" value={familyName} maxLength={160}
          autoComplete="off" disabled={locked} onChange={event => { setFamilyName(event.target.value); setTyping(true); clear("familyName"); }} /></Field>
        <Field label={text.organisation}><input value={organisationName} maxLength={200} autoComplete="off" list={`${id}-clubs`}
          disabled={locked} onChange={event => setOrganisationName(event.target.value)} /></Field>
        <Field label={text.registrationCard} error={registrationErrors.card}><input value={newCard} inputMode="numeric" maxLength={32}
          autoComplete="off" disabled={locked} onChange={event => { setNewCard(event.target.value); clear("card"); }} /></Field>
      </div>
      <datalist id={`${id}-clubs`}>{clubs.map(name => <option key={name} value={name} />)}</datalist>
      {runners.length > 0 && <p className={styles.suggestionsTitle} aria-hidden="true">{text.registrationSuggestions}</p>}
      {runners.length > 0 && <ul className={styles.runnerSuggestions} aria-label={text.registrationSuggestions}>
        {runners.map(runner => <li key={runner.personId ?? runnerSuggestionLabel(runner)}>
          <Button variant="secondary" disabled={locked} aria-label={text.registrationChoose(runnerSuggestionLabel(runner))}
            onClick={() => choose(runner)}>{runnerSuggestionLabel(runner)}</Button></li>)}
      </ul>}
      {target?.startRule === "FIXED" && (target.startDrawn
        ? <Notice tone="info">{text.registrationDrawnTimeHelp}</Notice>
        : <Field label={text.startClock} error={registrationErrors.startClock}
          help={startTimeOptional ? text.registrationLaterTimeHelp : text.timeHelp}><input value={startClock} inputMode="numeric"
          placeholder="18:30" autoComplete="off" disabled={locked} onChange={event => { setStartClock(event.target.value); clear("startClock"); }} /></Field>)}
      {/* ADR-0170 tillägg 2026-12-01: kryssas medan deltagaren läggs till, bara med "Betalning på plats". */}
      {data.paidOnSite && !ws.functionary && <label className={styles.check}><input type="checkbox" checked={registrationPaid}
        disabled={locked} onChange={event => setRegistrationPaid(event.target.checked)} />{paidText.checkbox}</label>}
      {targetFull && <Notice tone="attention">{text.classFull}</Notice>}
      {duplicates.length > 0 && registrationAttempt && <div className={styles.review} role="alert">
        <h3>{text.registrationReview}</h3>
        <ul className={styles.duplicateList}>{duplicates.map(row => <li key={row.entryId}>
          <span><strong>{row.givenName} {row.familyName}</strong> · {row.className} · {row.organisationName ?? text.none}
            {" · "}{row.reasons.map(reason => text.registrationReasons[reason]).join(" · ")}</span>
          <Button variant="quiet" disabled={busy} onClick={() => selectRegistrationCandidate(row.entryId)}>{text.registrationSelectExisting}</Button>
        </li>)}</ul>
        <label className={styles.confirmPerson}><input type="checkbox" checked={confirmDistinctPerson} disabled={busy}
          onChange={event => setConfirmDistinctPerson(event.target.checked)} />{text.registrationDistinctPerson}</label>
        <div className={styles.actions}>
          <Button variant="primary" disabled={busy || !confirmDistinctPerson} onClick={() => void submitRegistration(registrationAttempt)}>{text.registrationConfirm}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => { pending.current = undefined; sent.current = false;
            setRegistrationAttempt(undefined); }}>{text.cancel}</Button>
        </div>
      </div>}
      {registrationAttempt && unknown && <Notice tone="attention" role="alert"><p>{text.unreachable}</p>
        <div><Button disabled={busy} onClick={() => void submitRegistration(registrationAttempt)}>{text.retry}</Button></div></Notice>}
      {!registrationAttempt && <div className={styles.actions}>
        <Button variant="primary" type="submit" disabled={busy}>{text.registrationInspect}</Button>
        <span className={styles.muted}>{text.registrationHelp}</span>
      </div>}
      {registrationSaved && <Notice tone="ok" role="status">{registrationSaved}</Notice>}
    </form>}
  </section>;
}

/**
 * Byt klass i ett steg (ägaren efter Stockholm by Night 2026-12-09: «det var många steg så de som skötte programmet förstod
 * inte»). Välj klass → servern visar starttiden enligt nya klassens startsätt, varianten ur stämplingarna och resultatet före
 * och efter → bekräfta. En starttid skrivs bara in när den inte går att härleda (eller för att ändra den).
 */
function TransferForm({ ws }: { ws: Workspace }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const resultText = useTexts(publicResultSv, publicResultEn);
  const { busy, classId, confirmTransfer, data, disabled, pending, previewTransfer, selected, sent, setClassId, setMessage,
    setStartClock, setTransferAttempt, startClock, submitTransfer, target, targetFull, transferAttempt, transferPreview, unknown } = ws;
  if (transferAttempt && unknown) return <><h2>{text.changeClass}</h2><div className={styles.review} role="alert">
    <p>{transferAttempt.displayName}: {transferAttempt.previousClassName} → <strong>{transferAttempt.className}</strong></p>
    <p>{text.unreachable}</p>
    <button className="primary" disabled={busy} onClick={() => void submitTransfer(transferAttempt)}>{text.retry}</button>
    <button className="secondary" disabled={busy} onClick={() => { pending.current = undefined; sent.current = false; setTransferAttempt(undefined); }}>
      {text.cancel}</button>
  </div></>;
  if (!selected || !data) return <><h2>{text.changeClass}</h2><p>{text.chooseEntry}</p></>;
  const preview = transferPreview?.value?.targetClassId === classId ? transferPreview.value : undefined;
  const plan = preview?.plan;
  const clock = (value: string | null) => value ? formatClockTime(value, data.timeZone).slice(0, 5) : "";
  const status = (value: { status: string; elapsedMs?: number | undefined }) => [
    resultText.statusLabels[value.status as keyof typeof resultText.statusLabels] ?? value.status,
    value.elapsedMs !== undefined ? resultDuration(value.elapsedMs) : ""].filter(Boolean).join(" ");
  const needsTime = plan?.result?.after.reason === "MISSING_START" && target?.startRule === "FIXED";
  return <><h2>{text.changeClass}</h2>
    <form className={styles.workspace} noValidate onSubmit={event => void confirmTransfer(event)} data-testid="transfer-form">
      <p className={styles.workflowHelp}>{text.transferHelp}</p>
      <p>{text.previousTime}: {selected.fixedStartTime ? formatClockTime(selected.fixedStartTime, data.timeZone) : text.noFixedTime}</p>
      <label>{text.targetClass}<select value={classId} disabled={disabled} required onChange={(event) => {
        setClassId(event.target.value); setStartClock(""); setMessage("");
        if (event.target.value) void previewTransfer(event.target.value);
      }}>
        <option value="">{text.chooseClass}</option>{data.classes.filter((row) => row.id !== selected.classId && row.relayLegCount === undefined)
          .map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      {target && <p>{text.startRule}: <strong>{target.startRule === "FIXED" ? text.fixed : text.punch}</strong></p>}
      {target && <p>{text.capacityCount}: {target.entryCount} / {target.maxEntries ?? text.unlimited} {targetFull && <strong>— {text.classFull}</strong>}</p>}
      {target && !plan && !transferPreview?.error && <p role="status">{text.transferLoading}</p>}
      {target && transferPreview?.error && <p role="alert" className={styles.warning}>{text.transferPreviewError}</p>}
      {plan && <div className={styles.review} data-testid="transfer-preview">
        <p>{text.newTime}: <strong data-testid="transfer-start">{plan.start.source === "START_PUNCH" ? text.transferStart.START_PUNCH()
          : text.transferStart[plan.start.source](clock(plan.start.fixedStartTime))}</strong></p>
        {plan.variant.fit !== "NOT_FORKED" && <p className={plan.variant.fit === "NO_FIT" ? styles.warning : undefined} data-testid="transfer-variant">
          {text.transferVariantLabel}: <strong>{plan.variant.fit === "FITS" ? text.transferVariant.FITS(plan.variant.code ?? "")
            : plan.variant.fit === "NO_FIT" ? text.transferVariant.NO_FIT() : text.transferVariant.NO_READOUT(plan.variant.code)}</strong></p>}
        <p data-testid="transfer-result">{text.transferResultLabel}: {plan.result
          ? <strong>{text.transferResult(status(plan.result.before), status(plan.result.after))}</strong> : text.transferNoResult}</p>
        {plan.result?.manualDecision && <p className={styles.muted}>{text.transferManualDecision}</p>}
        {needsTime && <p className={styles.warning} role="note">{text.transferNeedsTime}</p>}
      </div>}
      {target?.startRule === "FIXED" && plan && <div className={styles.timeFields}>
        <label>{text.transferOtherTime}<input type="text" inputMode="numeric" autoComplete="off" placeholder="18:30" value={startClock}
          disabled={disabled} onChange={(event) => setStartClock(event.target.value)} /></label>
        <button type="button" className="secondary" disabled={disabled || !startClock.trim()}
          onClick={() => void previewTransfer(classId, startClock)}>{text.transferShowTime}</button>
        <p className={styles.muted}>{text.transferOtherTimeHelp}</p>
        {startClock.trim() && <TargetClassStartTimes key={`${target.id}:${data.snapshotVersion}`} entries={data.entries} classId={target.id}
          timeZone={data.timeZone} proposedTime={parseRaceClockNear(data.raceDate, startClock, data.timeZone, startReference(data.entries, target.id))} />}
      </div>}
      <button className="primary" disabled={disabled || busy || !classId || targetFull || !plan || needsTime && !startClock.trim()}>
        {target ? text.transferConfirm(target.name) : text.changeClass}</button>
    </form></>;
}
