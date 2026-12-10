"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { raceCopyEn } from "../../i18n/workspace-tools-en";
import { raceTypeEn } from "../../i18n/workspace-en";
import { useTexts } from "../language-provider";
import styles from "../race-administrator-workspace.module.css";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { RACE_INFO_MAX, settingsFormFrom } from "./settings-actions";
import { SECTION_SLUGS, sectionForPanel } from "../../lib/race-sections";
import { raceCopySv } from "../../i18n/race-copy-sv";
import { RaceTypeChoice } from "../race-type-choice";
import { CopyRaceDialog, type CopySource } from "../copy-race-dialog";
import { ActionRow, Button, DateInput, Field, Notice, Section, SectionPage, type SectionPageItem } from "../ui";
import { formatClockTime, zonedDate } from "../../lib/clock-time";
import { EventorSection } from "./eventor-section";
import { RaceDeleteSection } from "./race-delete-section";
import { RaceExportSection } from "./race-export-section";
import { ClubArchiveSection } from "./club-archive-section";
import { RadioSection } from "./radio-section";
import { SelfRegistrationSetting } from "./self-registration-setting";
import { PaidOnSiteSetting } from "./paid-on-site";
import { RaceFeeSettings } from "./race-fees";
import { raceFeesSv } from "../../i18n/race-fees-sv";
import { raceFeesEn } from "../../i18n/race-fees-en";
import { CardChangeWishSetting } from "./card-change-wishes";
import { cardChangeWishesSv } from "../../i18n/card-change-wishes-sv";
import { cardChangeWishesEn } from "../../i18n/card-change-wishes-en";
import { EntryDeadlineSetting } from "./withdrawn-entries";
import { withdrawnEntriesSv } from "../../i18n/withdrawn-entries-sv";
import { withdrawnEntriesEn } from "../../i18n/withdrawn-entries-en";
import { paidOnSiteSv } from "../../i18n/paid-on-site-sv";
import { paidOnSiteEn } from "../../i18n/paid-on-site-en";
import type { Workspace } from "./workspace-state";


/** ADR-0188 beslut 3: vad som händer med starttiderna när datumet ändras, eller varför det inte går. */
function DateMoveReview({ ws }: { ws: Workspace }) {
  const text = useTexts(raceTypeSv.settings, raceTypeEn.settings);
  const preview = ws.dateMovePreview!;
  const move = text.dateMove;
  const clock = (instant: string | null) => instant ? formatClockTime(instant, preview.timeZone).slice(0, 5) : "";
  const day = (instant: string | null) => instant ? zonedDate(instant, preview.timeZone) : "";
  if (preview.blocked.length > 0) return <Notice tone="error" role="alert"><div className={styles.review}>
    <p><strong>{move.blockedTitle(preview.toDate)}</strong></p>
    <ul className={styles.changeList}>{preview.blocked.map(block => <li key={block}>{move.blocked[block]}</li>)}</ul>
    <div><Button variant="secondary" onClick={ws.cancelDateMove}>{move.cancel}</Button></div>
  </div></Notice>;
  return <section className={styles.review} role="status" aria-label={move.title}>
    <h3>{move.title}</h3>
    <p>{move.summary(preview.fromDate, preview.toDate)}</p>
    <ul className={styles.changeList}>
      {preview.startTimeCount > 0 && <li>{move.startTimes(preview.startTimeCount, clock(preview.firstBefore), clock(preview.lastBefore))}</li>}
      {preview.drawClassCount > 0 && <li>{move.drawClasses(preview.drawClassCount)}</li>}
      {preview.relayLegCount > 0 && <li>{move.relayLegs(preview.relayLegCount)}</li>}
      {preview.firstAfter && <li>{move.after(day(preview.firstAfter), clock(preview.firstAfter), day(preview.lastAfter), clock(preview.lastAfter))}</li>}
      {preview.startListPublished && <li>{move.republish}</li>}
    </ul>
    <p className={styles.workflowHelp}>{move.journal}</p>
    <div className={styles.actions}>
      <Button variant="primary" disabled={ws.saving} onClick={() => void ws.saveSettings(true)}>{move.confirm}</Button>
      <Button variant="secondary" disabled={ws.saving} onClick={ws.cancelDateMove}>{move.cancel}</Button>
    </div>
  </section>;
}

/**
 * Inställningar (ADR-0170 beslut 1): namn, datum och tävlingstyp. Att byta typ ändrar bara vilka delar som
 * syns; inget tas bort. Här finns också länkar till stegen Publicera och Personer (ADR-0172), Eventor (typer som använder Eventor), radiokontroller
 * (typer med tävlingsmoment), hänvisningen till importen under Anmälda (ADR-0191), "Ny tävling som den här" (PLAN.md steg 21), "Exportera tävlingen" (steg 27) och
 * (för ägaren) att ta bort tävlingen.
 */
export function SettingsPanel({ ws }: { ws: Workspace }) {
  const raceCopyText = useTexts(raceCopySv, raceCopyEn);
  const raceTypeText = useTexts(raceTypeSv, raceTypeEn);
  const text = useTexts(raceTypeSv.settings, raceTypeEn.settings);
  const paidText = useTexts(paidOnSiteSv, paidOnSiteEn);
  const feeText = useTexts(raceFeesSv, raceFeesEn);
  const wishText = useTexts(cardChangeWishesSv.setting, cardChangeWishesEn.setting);
  const deadlineText = useTexts(withdrawnEntriesSv, withdrawnEntriesEn).deadline;
  const { changeSettings, data, navigateStep, profile, raceId, saveSettings, saving, settingsAttempt, settingsErrors, settingsForm,
    settingsMessage, shows, workflowLocked } = ws;
  const [copySource, setCopySource] = useState<CopySource>();
  const chosen = useSearchParams()?.get("avsnitt") ?? undefined;
  if (!shows("SETTINGS") || !data) return null;
  const form = settingsForm ?? settingsFormFrom(data);
  const infoText = ws.raceInfoText;
  // ADR-0188 beslut 3: starttider följer med till ett nytt datum; med resultat går datumet inte att ändra (servern kontrollerar
  // också avläsningar, stämplingar och incheckning).
  const dateLocked = data.entries.some(entry => entry.effectiveResult.state !== "NO_PUBLISHED_RESULT");
  const withStartTimes = data.entries.some(entry => entry.fixedStartTime !== null);
  const locked = saving || workflowLocked;
  const id = `settings-${raceId}`;
  const publish = sectionForPanel(profile, "PUBLISH");
  const people = sectionForPanel(profile, "PEOPLE");
  const entries = sectionForPanel(profile, "ENTRIES");
  const drawStart = profile.features.draw ? sectionForPanel(profile, "START") : undefined;
  const showSelfRegistration = data.raceType !== "PARTY" && data.raceType !== "RELAY";
  const showSteps = !!publish || !!people || (profile.features.import && !!entries);
  const sections: SectionPageItem[] = [
    { id: "tavlingen", label: text.menu.tavlingen },
    ...showSelfRegistration ? [{ id: "sjalvregistrering", label: text.menu.sjalvregistrering }] : [],
    { id: "betalning", label: text.menu.betalning },
    { id: "klubb", label: text.menu.klubb },
    ...profile.features.eventor || profile.features.eventorRunners ? [{ id: "eventor", label: text.menu.eventor }] : [],
    ...profile.features.radio ? [{ id: "radio", label: text.menu.radio }] : [],
    ...showSteps ? [{ id: "steg", label: text.menu.steg }] : [],
    { id: "kopiera", label: text.menu.kopiera },
    { id: "sakerhetskopia", label: text.menu.sakerhetskopia },
    { id: "ta-bort", label: text.menu["ta-bort"] }];
  // Steg F8 (docs/form.md «Avsnittsmeny»): ett avsnitt i taget, valt i adressen (`?del=installningar&avsnitt=…`).
  const active = sections.some(item => item.id === chosen) ? chosen! : "tavlingen";
  const settingsHref = `?del=${SECTION_SLUGS.SETTINGS}`;
  return <div className={styles.workflowGroup}>
    <Section id={id} title={text.title} help={text.help} lead>
      <SectionPage items={sections} active={active} chosen={chosen !== undefined} label={text.menuLabel} testId="settings-sections"
        hrefFor={item => `${settingsHref}&avsnitt=${encodeURIComponent(item)}`} back={{ href: settingsHref, label: text.title }}>
        {active === "tavlingen" && <Section id={`${id}-race`} title={text.menu.tavlingen}>
        <form className={styles.settingsForm} noValidate onSubmit={event => { event.preventDefault(); if (!ws.dateMovePreview) void saveSettings(); }}>
          <div className={styles.settingsFields}>
            <Field label={text.eventName} error={settingsErrors.eventName}><input value={form.eventName} minLength={2} maxLength={160} required disabled={locked || !!settingsAttempt}
              onChange={event => changeSettings({ eventName: event.target.value })} /></Field>
            <Field label={text.raceName} error={settingsErrors.raceName} help={text.raceNameHelp}><input value={form.raceName} maxLength={160} disabled={locked || !!settingsAttempt}
              onChange={event => changeSettings({ raceName: event.target.value })} /></Field>
            <Field label={text.raceDate} error={settingsErrors.raceDate} help={dateLocked ? text.raceDateLocked : withStartTimes ? text.dateMove.help : undefined}><DateInput value={form.raceDate}
              disabled={locked || dateLocked || !!settingsAttempt} onChange={event => changeSettings({ raceDate: event.target.value })} /></Field>
          </div>
          <RaceTypeChoice name={`${id}-type`} value={form.raceType} disabled={locked || !!settingsAttempt}
            onChange={raceType => changeSettings({ raceType })} />
          {/* Steg 33: information till löparna och bricka i den publika startlistan. */}
          <fieldset className={styles.settingsInfo}>
            <legend>{infoText.title}</legend>
            <Field label={infoText.info} error={settingsErrors.info} help={infoText.infoHelp(form.info.length, RACE_INFO_MAX)}>
              <textarea value={form.info} rows={4} maxLength={RACE_INFO_MAX} disabled={locked || !!settingsAttempt}
                onChange={event => changeSettings({ info: event.target.value })} /></Field>
            {/* ADR-0188 beslut 2: med lottning sätts första start i Start → Lottning; här visas den med en länk dit. */}
            {drawStart ? <div className={styles.fieldWithHelpBlock}>
              <span className={styles.fieldLabel}>{infoText.firstStart}</span>
              <p><strong>{data.firstStartTime ?? infoText.firstStartUnset}</strong></p>
              <p className={styles.workflowHelp}>{infoText.firstStartFromDraw}</p>
              <div><Button variant="secondary" onClick={() => navigateStep(drawStart.id)}>{infoText.firstStartOpenDraw}</Button></div>
            </div>
            : <Field label={infoText.firstStart} error={settingsErrors.firstStartTime} help={infoText.firstStartHelp}>
              <input className={styles.settingsTime} value={form.firstStartTime} type="text" inputMode="numeric" autoComplete="off"
                spellCheck={false} placeholder="TT:MM" maxLength={5} disabled={locked || !!settingsAttempt}
                onChange={event => changeSettings({ firstStartTime: event.target.value })} /></Field>}
            <div className={styles.fieldWithHelpBlock}>
              <label className={styles.check}><input type="checkbox" checked={form.publicStartListCardNumbers}
                disabled={locked || !!settingsAttempt} aria-describedby={`${id}-cards-help`}
                onChange={event => changeSettings({ publicStartListCardNumbers: event.target.checked })} />{infoText.cardNumbers}</label>
              <p className={styles.workflowHelp} id={`${id}-cards-help`}>{infoText.cardNumbersHelp}</p>
            </div>
          </fieldset>
          {ws.dateMovePreview && <DateMoveReview ws={ws} />}
          {settingsMessage && <Notice tone={settingsMessage.tone} role={settingsMessage.tone === "ok" ? "status" : "alert"}>
            {settingsMessage.text}</Notice>}
          {!ws.dateMovePreview && <div><Button variant="primary" type="submit" disabled={locked}>{text.save}</Button></div>}
        </form>
        </Section>}
        {/* Steg 41: för en fest finns valet i fest-arbetsytan; stafett har inget. */}
        {active === "sjalvregistrering" && <Section id={`${id}-self-registration`} title={ws.selfRegistrationText.settingTitle}>
          <SelfRegistrationSetting ws={ws} />
        </Section>}
        {/* ADR-0170 tillägg 2026-12-01: "Betald på plats" i deltagarkortet; avgifterna faktureras i Eventor. */}
        {/* ADR-0170 tillägg 2026-12-05: anmälningsstoppet avgör om en avanmäld stryks eller blir återbud (ska betala). */}
        {active === "betalning" && <Section id={`${id}-entry-deadline`} title={deadlineText.title}>
          <EntryDeadlineSetting ws={ws} />
        </Section>}
        {active === "betalning" && <Section id={`${id}-paid-on-site`} title={paidText.settingTitle}>
          <PaidOnSiteSetting ws={ws} />
        </Section>}
        {/* Fel efter SBN 2026-12-09: avgiften för anmälningar i O-Tid, påslag och hyrbricka till resultatfilen. */}
        {active === "betalning" && data.raceType !== "PARTY" && <Section id={`${id}-fees`} title={feeText.settingsTitle}>
          <RaceFeeSettings ws={ws} />
        </Section>}
        {/* Ägaren 2026-12-06: «Anmäl brickbyte» på tävlingssidan och listan Önskade brickbyten under Anmälda. */}
        {active === "betalning" && data.raceType !== "PARTY" && <Section id={`${id}-card-change-wishes`} title={wishText.title}>
          <CardChangeWishSetting ws={ws} />
        </Section>}
        {active === "klubb" && <ClubArchiveSection raceId={raceId} disabled={locked} />}
        {active === "eventor" && <EventorSection ws={ws} runnersOnly={!profile.features.eventor} />}
        {active === "radio" && <RadioSection raceId={raceId} disabled={locked} />}
        {/* Publiceringen (steg Publicera), Personer (översynen 2026-11-17) och importen (ADR-0191 beslut 3, under Anmälda) finns i sina
            steg; här bara vägarna dit. */}
        {active === "steg" && <Section id={`${id}-steps`} title={text.menu.steg}>
          {publish && <ActionRow testId="settings-publish" title={raceTypeText.sections.PUBLISH} help={text.publishLink}
            action={<Button onClick={() => navigateStep(publish.id)}>{text.publishOpen}</Button>} />}
          {people && <ActionRow testId="settings-people" title={raceTypeText.sections.PEOPLE} help={text.peopleLink}
            action={<Button onClick={() => navigateStep(people.id)}>{text.peopleOpen}</Button>} />}
          {profile.features.import && entries && <ActionRow testId="settings-import" title={text.import} help={text.importHelp}
            action={<Button onClick={() => navigateStep(entries.id)}>{text.importOpen}</Button>} />}
        </Section>}
        {active === "kopiera" && <Section id={`${id}-copy`} title={raceCopyText.settingsTitle} help={raceCopyText.settingsHelp}>
          <div><Button disabled={locked} onClick={() => setCopySource({ raceId, eventName: data.eventName,
            raceName: data.raceName, raceDate: data.raceDate })}>{raceCopyText.settingsAction}</Button></div>
          <CopyRaceDialog source={copySource} onClose={() => setCopySource(undefined)} />
        </Section>}
        {active === "sakerhetskopia" && <RaceExportSection ws={ws} />}
        {active === "ta-bort" && <RaceDeleteSection raceId={raceId} eventName={data.eventName} disabled={locked} />}
      </SectionPage>
    </Section>
  </div>;
}
