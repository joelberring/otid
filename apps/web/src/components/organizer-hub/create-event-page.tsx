"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { organizerEventCreateRequestSchema, type OrganisationSummary, type RaceType } from "@o-tid/contracts";
import { clubLeadersEn } from "../../i18n/club-leaders-en";
import { clubLeadersSv } from "../../i18n/club-leaders-sv";
import { formErrorsSv } from "../../i18n/form-errors-sv";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { formErrorsEn } from "../../i18n/workspace-small-en";
import { raceTypeEn } from "../../i18n/workspace-en";
import { hasErrors, validateCreateRace, type CreateRaceInput, type FieldErrors } from "../../lib/form-validation";
import { createSubmitLabel } from "../../lib/hub-start";
import { OrganiserChoiceField } from "../club-affiliation/organiser-choice-field";
import { ClubMapChoiceField, type ClubMapChoice } from "../club-archive/club-map-picker";
import { useTexts } from "../language-provider";
import { RaceTypeChoice } from "../race-type-choice";
import { Button, DateInput, Field, focusFirstError } from "../ui";
import { useCreateRace } from "./use-create-race";
import { useMyEvents } from "./use-my-events";
import pageStyles from "./hub.module.css";
import styles from "./create-event.module.css";

/**
 * Steg F4: «Ny träning eller tävling» som egen sida (`/organizer/arrangemang/nytt`) i stället för ett formulär som alltid stod
 * framme i Mitt O-Tid. Samma fält, samma kontroller och samma sparade försök; knappen heter efter typen («Skapa träning»).
 */
export function CreateEventPage() {
  const copy = useTexts(organizerSv, organizerEn);
  const text = useTexts(hubSv, hubEn);
  const raceTypeText = useTexts(raceTypeSv, raceTypeEn);
  const formErrorText = useTexts(formErrorsSv, formErrorsEn);
  const organiserText = useTexts(clubLeadersSv.organiser, clubLeadersEn.organiser);
  const { session, error } = useMyEvents(false);
  const creating = useCreateRace(session);
  const { attempt, busy, message } = creating;
  const [errors, setErrors] = useState<FieldErrors<keyof CreateRaceInput>>({});
  const [type, setType] = useState<RaceType>("TRAINING");
  const [clubMap, setClubMap] = useState<ClubMapChoice>();
  /** Ägaren 2026-11-15: arrangörsklubben väljs aktivt (null = ingen klubb, undefined = inte valt än). */
  const [organiser, setOrganiser] = useState<OrganisationSummary | null>();
  const [organiserError, setOrganiserError] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (attempt) heading.current?.focus({ preventScroll: true }); }, [attempt?.requestId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const value = (name: string) => { const field = form.get(name); return typeof field === "string" ? field : ""; };
    const input = { eventName: value("eventName"), stageName: value("raceName"), raceDate: value("raceDate").trim(), timeZone: value("timeZone") };
    // Egna fältfel i stället för webbläsarens (PLAN.md steg 24).
    const found = validateCreateRace(input, formErrorText);
    setErrors(found);
    setOrganiserError(organiser === undefined ? organiserText.required : undefined);
    if (hasErrors(found)) { focusFirstError(element); return; }
    if (organiser === undefined) { element.querySelector<HTMLElement>("[data-testid=create-organiser] button")?.focus(); return; }
    try {
      const request = organizerEventCreateRequestSchema.parse({ formatVersion: 1, eventName: input.eventName, raceName: input.stageName.trim(),
        raceDate: input.raceDate, timeZone: input.timeZone.trim(), raceType: form.get("raceType"), organisationId: organiser?.organisationId ?? null });
      await creating.create(request, false, clubMap);
    } catch (problem) {
      creating.setMessage(problem instanceof Error ? problem.message : copy.genericError);
    }
  }

  const mine = !!session && !!attempt && attempt.accountId === session.accountId;
  const other = !!session && !!attempt && attempt.accountId !== session.accountId;
  return <main className={pageStyles.page}>
    <header className={pageStyles.head}><div>
      <h1 className={pageStyles.title} ref={heading} tabIndex={-1}>{text.createTitle}</h1>
      <p className={pageStyles.lead}>{copy.createHint}</p></div></header>
    {error && <p role="alert">{error}</p>}
    {!attempt && <form className={styles.form} noValidate onSubmit={event => void submit(event)} aria-label={text.createTitle}
      id="organizer-create-event">
      <Field label={copy.eventName} error={errors.eventName}><input name="eventName" maxLength={160} disabled={busy}
        onChange={() => errors.eventName && setErrors({ ...errors, eventName: undefined })} /></Field>
      <Field label={copy.raceName} error={errors.stageName} help={copy.raceNameHelp}><input name="raceName" maxLength={160}
        disabled={busy} onChange={() => errors.stageName && setErrors({ ...errors, stageName: undefined })} /></Field>
      <Field label={copy.date} error={errors.raceDate} className={styles.date}><DateInput name="raceDate"
        disabled={busy} onChange={() => errors.raceDate && setErrors({ ...errors, raceDate: undefined })} /></Field>
      {/* Användartest 2026-11-12: Träning förvald, det är vad en ny användare oftast gör. */}
      <RaceTypeChoice name="raceType" defaultValue="TRAINING" disabled={busy} onChange={setType} />
      <OrganiserChoiceField value={organiser} disabled={busy} error={organiserError}
        onChange={value => { setOrganiser(value); setOrganiserError(undefined); }} />
      {/* Tidszonen behövs nästan aldrig: förvald Europe/Stockholm och ändras under "Mer". */}
      <details className={styles.more} open={errors.timeZone ? true : undefined}>
        <summary>{copy.more}</summary>
        <Field label={copy.timeZone} error={errors.timeZone} help={copy.timeZoneHelp}><input name="timeZone"
          defaultValue="Europe/Stockholm" maxLength={100} disabled={busy} /></Field>
      </details>
      <ClubMapChoiceField value={clubMap} disabled={busy} onChange={setClubMap} />
      <Button variant="primary" type="submit" className={styles.submit} disabled={busy || !session} aria-busy={busy}
        data-testid="create-race-submit">{createSubmitLabel(type, copy.createSubmit)}</Button>
    </form>}
    {attempt && <div className={styles.uncertain} role="alert">
      <h2>{mine ? copy.createUnconfirmed : copy.savedAttemptOtherAccountTitle}</h2>
      <p>{other ? copy.attemptBelongsToOtherAccount : copy.createUnconfirmedHint}</p>
      <dl><dt>{copy.eventName}</dt><dd>{attempt.request.eventName}</dd>
        <dt>{copy.raceName}</dt><dd>{attempt.request.raceName || copy.noRaceName}</dd>
        <dt>{copy.date}</dt><dd>{attempt.request.raceDate}</dd>
        <dt>{raceTypeText.typeLegend}</dt><dd>{raceTypeText.types[attempt.request.raceType ?? "STANDARD"].name}</dd>
        <dt>{copy.timeZone}</dt><dd>{attempt.request.timeZone}</dd></dl>
      <div className={styles.actions}>
        {mine && <Button variant="primary" disabled={busy || !session} onClick={() => void creating.submit(attempt)}>{copy.retrySameAttempt}</Button>}
        <Button disabled={busy} onClick={creating.cancelAttempt}>{other ? copy.abandonSavedAttempt : copy.abandonAttempt}</Button>
      </div>
    </div>}
    <p className={pageStyles.message} role="status" aria-live="polite">{message}</p>
  </main>;
}
