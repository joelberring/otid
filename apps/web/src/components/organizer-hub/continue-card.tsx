"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { entryTransferCandidatesSchema } from "@o-tid/contracts";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { mapProjectEn } from "../../i18n/map-project-en";
import { mapProjectSv } from "../../i18n/map-project-sv";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { raceTypeEn } from "../../i18n/workspace-en";
import { humanDate } from "../../lib/human-date";
import { canOpenWorkspace, canSetCourses, courseSettingHref, mapStem, raceHref, type ContinueTarget, type RaceRow } from "../../lib/hub-rows";
import { raceTypeProfile, workspacePath, type Section } from "../../lib/race-sections";
import { checklistFacts, sectionStatus } from "../../lib/section-status";
import { useLanguage, useTexts } from "../language-provider";
import { Facts, LinkButton } from "../ui";
import { rowName, useUsedText } from "./hub-parts";
import styles from "./hub.module.css";

/**
 * Arbetsytans första steg som inte är klart (samma bedömning som stegen i arbetsytan), för ägare och administratörer. Läses ur
 * deltagarlistan för det enda loppet i kortet; utan svar visas inget nästa steg.
 */
function useNextStep(row: RaceRow | undefined): Section | undefined {
  const language = useLanguage();
  const [step, setStep] = useState<Section>();
  const raceId = row?.race.raceId;
  const admin = row && (row.event.role === "OWNER" || row.event.role === "ADMIN");
  useEffect(() => {
    setStep(undefined);
    if (!raceId || !admin) return;
    let active = true;
    void fetch(`/api/admin/races/${encodeURIComponent(raceId)}/administrator/transfer-candidates`, { credentials: "same-origin", cache: "no-store" })
      .then(async response => response.ok ? entryTransferCandidatesSchema.parse(await response.json()) : undefined)
      .then(data => {
        if (!active || !data) return;
        const facts = checklistFacts(data, {});
        setStep(raceTypeProfile(data.raceType).course.find(section => sectionStatus(section, facts, data.raceType, language).tone !== "DONE"));
      })
      .catch(() => { /* utan svar visas inget nästa steg; arbetsytan visar läget */ });
    return () => { active = false; };
  }, [raceId, admin, language]);
  return step;
}

/**
 * «Fortsätt där du var»: sidans enda kort. Arrangemangets eller kartprojektets bild (steg F5) står till vänster när den finns
 * (i telefonen som en liten ruta); annars är kortet smalare.
 */
export function ContinueCard({ target }: { target: ContinueTarget }) {
  return target.kind === "race" ? <RaceCard row={target.row} /> : <MapCard target={target} />;
}

function RaceCard({ row }: { row: RaceRow }) {
  const text = useTexts(hubSv, hubEn);
  const copy = useTexts(organizerSv, organizerEn);
  const typeText = useTexts(raceTypeSv, raceTypeEn);
  const language = useLanguage();
  const step = useNextStep(row);
  const stepName = step ? typeText.sections[step.label] : undefined;
  const date = humanDate(row.race.raceDate, language, row.today);
  const picture = row.event.pictureUrl;
  return <section className={styles.continue} aria-labelledby="hub-continue-title" data-testid="hub-continue" data-picture={Boolean(picture)}>
    {picture && <img className={styles.continuePicture} src={picture} alt="" data-testid="hub-continue-picture" />}
    <div className={styles.continueBody}>
      <p className={styles.kicker}>{text.continue}</p>
      <h2 id="hub-continue-title" className={styles.continueName}>
        <Link href={raceHref(row)}>{rowName(row, copy.raceNumber)}</Link></h2>
      <Facts className={styles.continueFacts} items={[
        { key: "date", label: text.facts.date, value: date },
        { key: "type", label: text.facts.type, value: typeText.types[row.race.raceType].name },
        { key: "map", label: text.facts.map, value: row.race.mapName ? mapStem(row.race.mapName) : undefined },
        { key: "next", label: text.facts.next, value: stepName && step && <Link className={styles.next} href={workspacePath(row.race.raceId, step.id)}>{stepName}</Link> }
      ]} />
      <p className={styles.continueLine}>{[date, stepName ? text.nextStepLine("") : ""].filter(Boolean).join(" · ")}
        {stepName && <span className={styles.next}>{stepName}</span>}</p>
      <div className={styles.continueActions}>
        {canOpenWorkspace(row) && <LinkButton variant="primary" href={raceHref(row)} data-testid="hub-continue-open">
          <span className={styles.wide}>{text.openWorkspace}</span><span className={styles.narrow}>{text.open}</span></LinkButton>}
        {canSetCourses(row) && <LinkButton className={styles.phoneOff} href={courseSettingHref(row)}>
          {row.race.courseSetting === "MAP" ? text.mapErrors : text.courseSetting}</LinkButton>}
        {!canOpenWorkspace(row) && <LinkButton variant="primary" className={styles.phoneOn} href={courseSettingHref(row)}>{text.open}</LinkButton>}
      </div>
    </div>
  </section>;
}

function MapCard({ target }: { target: Extract<ContinueTarget, { kind: "map" }> }) {
  const text = useTexts(hubSv, hubEn);
  const list = useTexts(mapProjectSv.list, mapProjectEn.list);
  const used = useUsedText();
  const project = target.project;
  const href = `/organizer/map-projects/${encodeURIComponent(project.projectId)}`;
  const picture = project.pictureUrl;
  return <section className={styles.continue} aria-labelledby="hub-continue-title" data-testid="hub-continue" data-picture={Boolean(picture)}>
    {picture && <img className={styles.continuePicture} src={picture} alt="" data-testid="hub-continue-picture" />}
    <div className={styles.continueBody}>
      <p className={styles.kicker}>{text.continue}</p>
      <h2 id="hub-continue-title" className={styles.continueName}><Link href={href}>{project.name}</Link></h2>
      <Facts className={styles.continueFacts} items={[
        { key: "club", label: text.facts.map, value: project.club?.name ?? list.own },
        { key: "used", label: text.facts.used, value: used(project.lastActiveAt) },
        { key: "changes", label: text.facts.changes, value: project.changedObjects > 0 ? list.changed(project.changedObjects) : undefined }
      ]} />
      <p className={styles.continueLine}>{[project.club?.name ?? list.own, used(project.lastActiveAt)].join(" · ")}</p>
      <div className={styles.continueActions}>
        <LinkButton variant="primary" href={`${href}/map`} data-testid="hub-continue-open">
          <span className={styles.wide}>{text.openMap}</span><span className={styles.narrow}>{text.open}</span></LinkButton>
      </div>
    </div>
  </section>;
}
