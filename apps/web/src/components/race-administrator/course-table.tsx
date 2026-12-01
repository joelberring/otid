"use client";

import type { Texts } from "../../lib/language";
import { useEffect, type ReactNode } from "react";
import { removalEn } from "../../i18n/workspace-tools-en";
import { courseVariantsEn } from "../../i18n/workspace-tools-en";
import { raceAdministratorEn } from "../../i18n/workspace-admin-en";
import { useTexts, useLocale } from "../language-provider";
import styles from "../race-administrator-workspace.module.css";
import type { CourseEditListResponse } from "@o-tid/contracts";
import { raceAdministratorSv } from "../../i18n/race-administrator-sv";
import { courseVariantsSv } from "../../i18n/course-variants-sv";
import { Button, Field, LinkButton, Notice, RowMenu, Section, Table, numeric } from "../ui";
import { RemovalReview } from "./removal-review";
import { removalSv } from "../../i18n/removal-sv";
import { courseMeasures } from "../../lib/lists/result-list-model";
import { focusCourseFile } from "./course-file-section";
import { courseSettingLink, leadsStep, useStepPlace } from "./shell";
import { courseDataSv } from "../../i18n/course-data-sv";
import { courseDataEn } from "../../i18n/course-setting-link-en";
import type { Workspace } from "./workspace-state";
import { forkingLetters } from "@o-tid/domain";
import type { forkingSv } from "../../i18n/forking-sv";
import { ForkingDiagram } from "../forking/forking-diagram";
import { ForkingEditor } from "./forking-editor";
import { ControlMapButton } from "../control-map/control-map-dialog";

type CourseRow = CourseEditListResponse["courses"][number];

/**
 * Översynen 2026-11-17: tomläget har tre jämbördiga val – banläggningen (banorna på kartan), "Ny bana" (skriv kontrollerna)
 * och banfilen – med en rad om när man väljer vart och ett.
 */
function EmptyCourses({ ws, newCourse }: { ws: Workspace; newCourse: ReactNode }) {
  const all = useTexts(raceAdministratorSv, raceAdministratorEn), text = all.courseEmptyChoices;
  const courseSetting = ws.functionary ? undefined : courseSettingLink(ws);
  return <div className={styles.emptyChoices} data-testid="courses-empty">
    <p><strong>{all.courseEditNoCourses}</strong></p>
    <ul>
      {courseSetting && <li><a className={styles.choicePrimary} href={courseSetting.href} data-testid="courses-empty-map"
        onClick={event => { if (!ws.mayLeave()) event.preventDefault(); }}>{text.map}</a><p>{text.mapHelp}</p></li>}
      <li>{newCourse}<p>{text.writeHelp}</p></li>
      <li><Button variant="secondary" onClick={() => focusCourseFile(ws.raceId)}>{text.file}</Button><p>{text.fileHelp}</p></li>
    </ul>
  </div>;
}

/** Banor som tabell med "Redigera bana" i raden (ADR-0169 beslut 4). */
export function CourseTable({ ws, visible }: { ws: Workspace; visible: boolean }) {
  const locale = useLocale();
  const removalText = useTexts(removalSv, removalEn);
  const text = useTexts(raceAdministratorSv, raceAdministratorEn), forking = ws.forkingText;
  const { authenticated, busy, courseEditSaved, courseFormOpen, courseList, courseListError, data, editingCourseId, loadCourses,
    openAssignedClass, operation, pending, profile, raceId, saving, setCourseFormOpen, startCourseEdit, workflowLocked } = ws;
  const stale = !courseList || (data !== undefined && courseList.snapshotVersion < data.snapshotVersion);
  useEffect(() => {
    if (visible && authenticated && data && !busy && !operation.current && !pending.current && stale && !courseListError) void loadCourses();
  }, [visible, authenticated, data, busy, stale, courseListError]);
  // ADR-0170: varianter och gafflingskontroll bara i typerna som har gafflingar.
  const variants = profile.features.variants;
  const courseSetting = ws.functionary ? undefined : courseSettingLink(ws);
  const empty = courseList?.courses.length === 0;
  const { eyebrow } = useStepPlace(ws);
  const openText = useTexts(courseDataSv, courseDataEn).offer.open;
  // Rogaining: kontrollerna med poäng står först och har sitt eget tomläge; banorna visas först när de finns.
  if (empty && profile.features.rogaining) return null;
  const newCourse = (primary: boolean) => <Button variant={primary ? "primary" : "secondary"} disabled={courseFormOpen}
    onClick={() => setCourseFormOpen(true)}>{text.courseClassOpen}</Button>;
  // Steg F7 (C01): stegets huvud med Ny bana, Kontrollkartan och banläggningen som vyns huvudknapp.
  return <Section id={`course-table-${raceId}`} title={text.courseEditTitle} help={empty ? undefined : text.courseEditHelp} lead={leadsStep(ws, "COURSES")} eyebrow={eyebrow}
    actions={!empty && courseList ? <>{!courseFormOpen && newCourse(!courseSetting)}
      {/* Steg 52: kontrollkartan i en egen dialog, så att den inte tar plats vid vanlig genomgång. */}
      <ControlMapButton ws={ws} />
      {courseSetting && <LinkButton variant="primary" href={courseSetting.href} prefetch={false}
        onClick={event => { if (!ws.mayLeave()) event.preventDefault(); }}>{ws.courseSetting === "MAP" ? courseSetting.label : openText}</LinkButton>}</> : undefined}>
    {courseEditSaved && <Notice tone="ok" role="status">{courseEditSaved}</Notice>}
    {ws.detailsMessage && <Notice tone={ws.detailsMessage === text.courseDetailsError ? "error" : "ok"} role="status">{ws.detailsMessage}</Notice>}
    {courseListError && <Notice tone="error" role="alert"><p>{courseListError}</p>
      <div><Button variant="secondary" disabled={saving} onClick={() => void loadCourses()}>{text.courseEditRetryList}</Button></div></Notice>}
    {!courseList && !courseListError && <p role="status" className={styles.workflowHelp}>{text.courseEditLoading}</p>}
    {empty && !courseFormOpen && <EmptyCourses ws={ws} newCourse={newCourse(!courseSetting)} />}
    {ws.removalMessage?.kind === "COURSE" && !courseList?.courses.some(row => row.courseId === ws.removalMessage?.id) &&
      <RemovalReview ws={ws} kind="COURSE" id={ws.removalMessage.id} />}
    {courseList && courseList.courses.length > 0 && <Table className={`${styles.courseTable} ${styles.cardTable}`}>
      <thead><tr>
        <th scope="col">{text.courseEditCourse}</th><th scope="col">{text.courseLengthColumn}</th>
        <th scope="col">{text.courseEditControlsColumn}</th>
        <th scope="col">{text.courseEditClasses}</th><th scope="col" className={numeric}>{text.courseEditEntries}</th>
        <th scope="col" className={numeric}>{text.courseEditReadOut}</th><th scope="col"><span className={styles.visuallyHidden}>{text.courseEditAction}</span></th>
      </tr></thead>
      <tbody>{courseList.courses.map(course => {
        const removing = (courseId: string) => (ws.removalAttempt?.kind === "COURSE" && ws.removalAttempt.id === courseId) ||
          (ws.removalMessage?.kind === "COURSE" && ws.removalMessage.id === courseId);
        const editing = course.courseId === editingCourseId;
        const details = course.courseId === ws.detailsCourseId;
        const forked = course.variants.length > 0;
        const measured = course.lengthMeters != null || course.climbMeters != null;
        return [<tr key={course.courseId}>
          <th scope="row">{course.name}</th>
          <td className={styles.courseLength} data-label={text.courseLengthColumn}>{measured ? courseMeasures(course.lengthMeters ?? null, course.climbMeters ?? null, undefined, locale)
            : <span className={styles.muted}>–</span>}</td>
          <td className={styles.controlCodes} data-label={text.courseEditControlsColumn}>{forked && variants ? <span className={styles.muted}>{forking.variantsBelow(course.variants.length)}</span>
            : course.controlCodes.join(" ")}</td>
          <td data-label={text.courseEditClasses}>{course.classes.length === 0 ? profile.features.relay ? <span className={styles.muted}>{text.courseEditNoClasses}</span>
            // Användartest 2026-11-12: en bana utan klass går inte att välja vid anmälan; säg det och erbjud Ny klass.
            : <span>{text.courseNoClassNotice} <button type="button" className={styles.inlineLink} disabled={workflowLocked}
              onClick={() => ws.openNewClass(course.courseVersionId)}>{text.courseAddClass}</button></span> : course.classes.map(raceClass =>
            <button key={raceClass.classId} type="button" className={styles.inlineLink} disabled={workflowLocked}
              onClick={() => openAssignedClass(raceClass.classId)}>{raceClass.name}</button>)}</td>
          <td className={numeric} data-label={text.courseEditEntries}>{course.entryCount}</td>
          <td className={numeric} data-label={text.courseEditReadOut}>{course.readOutCount}</td>
          <td className={styles.rowAction}><span className={styles.rowButtons}>{!editing && !forked && <Button variant="quiet" aria-label={text.courseEditOpenLabel(course.name)}
            disabled={saving || !!editingCourseId} onClick={() => startCourseEdit(course.courseId)}>{text.courseEditOpen}</Button>}
            {/* Steg 49: en bana gafflas i bilden; grundföljden är banans kontroller. */}
            {!editing && !forked && variants && !profile.features.rogaining && <Button variant="quiet" aria-label={forking.makeForkedLabel(course.name)}
              disabled={saving || !!editingCourseId} onClick={() => ws.startForkingEdit(course.courseId)}>{forking.makeForked}</Button>}
            {!details && <Button variant="quiet" aria-label={text.courseDetailsOpenLabel(course.name)} disabled={saving || !!ws.detailsCourseId}
              onClick={() => ws.startCourseDetails(course.courseId)}>{text.courseDetailsOpen}</Button>}
            {/* PLAN.md steg 27: ta bort en bana som ingen klass använder; annars ett besked om vilka klasser. */}
            {!editing && !details && <Button variant="danger" aria-label={removalText.courseDeleteLabel(course.name)}
              disabled={ws.disabled || !!editingCourseId} onClick={() => ws.prepareCourseRemoval(course.courseId)}>{removalText.courseDelete}</Button>}</span>
            {/* Översynen 2026-11-29 (B6, skiss C07): i telefonen samma val i radens meny «⋯». */}
            <span className={styles.rowMenu}><RowMenu label={text.courseRowMenu(course.name)} testId="course-row-menu" items={[
              ...(!editing && !forked ? [{ label: text.courseEditOpen, ariaLabel: text.courseEditOpenLabel(course.name), disabled: saving || !!editingCourseId,
                onSelect: () => startCourseEdit(course.courseId) }] : []),
              ...(!editing && !forked && variants && !profile.features.rogaining ? [{ label: forking.makeForked, ariaLabel: forking.makeForkedLabel(course.name),
                disabled: saving || !!editingCourseId, onSelect: () => ws.startForkingEdit(course.courseId) }] : []),
              ...(!details ? [{ label: text.courseDetailsOpen, ariaLabel: text.courseDetailsOpenLabel(course.name), disabled: saving || !!ws.detailsCourseId,
                onSelect: () => ws.startCourseDetails(course.courseId) }] : []),
              ...(!editing && !details ? [{ label: removalText.courseDelete, ariaLabel: removalText.courseDeleteLabel(course.name), danger: true,
                disabled: ws.disabled || !!editingCourseId, onSelect: () => ws.prepareCourseRemoval(course.courseId) }] : [])]} /></span></td>
        </tr>,
        // Steg 49: gafflingarna (bild, gafflingssätt, knappar och varianter) i en egen rad över hela tabellens bredd.
        forked && variants && <tr key={`${course.courseId}-forking`} className={styles.forkingRow}>
          <td colSpan={7}><div className={styles.forkingDetail}>
            <span className={styles.visuallyHidden}>{course.name} – </span><CourseVariants ws={ws} course={course} /></div></td>
        </tr>,
        editing && <tr key={`${course.courseId}-editor`} className={styles.editorRow}>
          <td colSpan={7}>{ws.courseEditForking ? <ForkingEditor ws={ws} course={course} /> : <CourseEditor ws={ws} courseName={course.name} />}</td>
        </tr>, details && <tr key={`${course.courseId}-details`} className={styles.editorRow}>
          <td colSpan={7}><CourseDetailsEditor ws={ws} courseName={course.name} /></td>
        </tr>, removing(course.courseId) && <tr key={`${course.courseId}-removal`} className={styles.editorRow}>
          <td colSpan={7}><div className={styles.rowReview}><RemovalReview ws={ws} kind="COURSE" id={course.courseId} /></div></td>
        </tr>];
      })}</tbody>
    </Table>}
  </Section>;
}

/** Steg 61: kontrollen före tävlingen i klartext, en rad per bana. Stoppar aldrig något. */
function Readiness({ ws, course, readiness }: { ws: Workspace; course: CourseRow; readiness: NonNullable<CourseRow["readiness"]> }) {
  const variantText = useTexts(courseVariantsSv, courseVariantsEn);
  // ADR-0198: varianter som banläggningen valt bort.
  const excluded = readiness.excludedCount ? ` · ${variantText.readinessExcluded(readiness.excludedCount)}` : "";
  // Användartestet 2026-11-12: utan anmälda är ingenting "klart för start" och inga varianter "används inte" än.
  if (readiness.ok && readiness.runnerCount === 0) return <p className={styles.workflowHelp} role="status" data-testid="forking-readiness">
    {variantText.readinessNoRunners(readiness.variantCount)}{excluded}</p>;
  if (readiness.ok) return <p className={styles.workflowHelp} role="status" data-testid="forking-readiness">
    {readiness.unusedVariants.length > 0 ? variantText.readinessOkUnused(readiness.unusedVariants) : variantText.readinessOk(readiness.variantCount)}{excluded}</p>;
  const problems = [
    ...(readiness.tooManyVariants ? [variantText.readinessTooMany(readiness.variantCount)] : []),
    ...(readiness.tooManyLetters ? [variantText.readinessLetters] : []),
    ...readiness.missingVariant.map(row => variantText.readinessMissing(row.className, row.count)),
    ...(readiness.unusedVariants.length > 0 && !readiness.unusedExpected ? [variantText.readinessUnused(readiness.unusedVariants)] : []),
    ...readiness.uneven.map(row => variantText.readinessUneven(row.className, row.point, row.counts))
  ];
  // Fel 2026-11-22: en ojämn klass kan fördelas om härifrån (besked med namn före och efter).
  const unevenClasses = [...new Set(readiness.uneven.map(row => row.className))]
    .flatMap(name => course.classes.filter(raceClass => raceClass.name === name));
  return <><Notice tone="attention" role="status"><span data-testid="forking-readiness">
    <strong>{variantText.readinessLabel}:</strong> {problems.join(" · ")}{excluded}</span>
    {unevenClasses.map(raceClass => <span key={raceClass.classId}> <Button variant="secondary" aria-label={variantText.rebalanceLabel(raceClass.name)}
      disabled={ws.disabled || ws.workflowLocked || !!ws.rebalancePreview} onClick={() => void ws.previewRebalance(raceClass.classId)}>
      {unevenClasses.length === 1 ? variantText.rebalance : variantText.rebalanceLabel(raceClass.name)}</Button></span>)}
  </Notice></>;
}

/** Beskedet före "Fördela om jämnt": vilka löpare som byter variant, och bekräftelse. */
function RebalanceReview({ ws, course }: { ws: Workspace; course: CourseRow }) {
  const variantText = useTexts(courseVariantsSv, courseVariantsEn);
  const preview = ws.rebalancePreview;
  const raceClass = preview && course.classes.find(row => row.classId === preview.classId);
  if (!preview || !raceClass) return ws.rebalanceMessage && course.classes.some(row => row.classId === ws.rebalanceClassId)
    ? <Notice tone="ok" role="status">{ws.rebalanceMessage}</Notice> : null;
  return <Notice tone="attention" role="alert"><div data-testid="rebalance-review">
    <strong>{variantText.rebalanceTitle(raceClass.name, preview.changes.length)}</strong>
    <ul>{preview.changes.map(change => <li key={change.entryId}>{variantText.rebalanceRow(change.name, change.from, change.to)}</li>)}</ul>
    <p>{variantText.rebalanceHelp}</p>
    {preview.startListPublished && <p data-testid="rebalance-start-list"><strong>{variantText.rebalanceStartList}</strong></p>}
    <Button variant="primary" disabled={ws.disabled} onClick={() => void ws.confirmRebalance()}>{preview.startListPublished ? variantText.rebalanceConfirmPublished : variantText.rebalanceConfirm}</Button>{" "}
    <Button variant="quiet" disabled={ws.disabled} onClick={ws.cancelRebalance}>{variantText.rebalanceCancel}</Button>
  </div></Notice>;
}

/**
 * Antal anmälda och avlästa per alternativ (enkel gaffling) eller för hela fjärilen (vid första slingan), efter grenens
 * bokstav. Inga antal när banan saknar anmälda, så att bilden är lugn medan banan byggs.
 */
function branchCount(course: CourseRow, forking: Texts<typeof forkingSv>) {
  const letters = course.forking ? forkingLetters({ items: course.forking.items }) : [];
  return (item: number, branch: number) => {
    const view = course.forking;
    if (!view || course.entryCount === 0) return undefined;
    const kind = view.items[item]?.kind;
    if (kind === "LOOP" && branch > 0) return undefined;
    const on = course.variants.filter(variant => kind === "LOOP" || view.variants.find(row => row.code === variant.code)?.choices[item] === branch);
    const entries = on.reduce((sum, row) => sum + row.entryCount, 0), readOut = on.reduce((sum, row) => sum + row.readOutCount, 0);
    const own = letters[item] ?? [];
    const letter = kind === "LOOP" ? own.join(", ") : own[branch] ?? String(branch + 1);
    return { text: forking.branchCountShort(entries, readOut), description: forking.branchCount(letter, kind === "LOOP", forking.branchCountLong(entries, readOut)) };
  };
}

/**
 * Gafflad bana: bilden (steg 49) med anmälda och avlästa per gren, gafflingssättet, rättvisekontrollen, längderna och
 * varje variant. En sparad struktur redigeras i bilden; varianter från en banfil redigeras var för sig eller görs om
 * till struktur när det går.
 */
function CourseVariants({ ws, course }: { ws: Workspace; course: CourseRow }) {
  const variantText = useTexts(courseVariantsSv, courseVariantsEn);
  const text = useTexts(raceAdministratorSv, raceAdministratorEn), forking = ws.forkingText;
  const { editingCourseId, profile, saving, startCourseEdit } = ws;
  const view = course.forking;
  const fairness = course.fairness;
  const lengths = fairness && fairness.shortestMeters !== null && fairness.longestMeters !== null
    ? { shortest: fairness.shortestMeters, longest: fairness.longestMeters } : undefined;
  const mode = course.forkingMode ?? "BALANCED";
  const id = `forking-mode-${course.courseId}`;
  return <div className={styles.courseVariants}>
    <strong>{variantText.forked(course.variants.length)}</strong>
    {course.readiness && <Readiness ws={ws} course={course} readiness={course.readiness} />}
    <RebalanceReview ws={ws} course={course} />
    {view && <ForkingDiagram items={view.items} letters={forkingLetters({ items: view.items })} count={branchCount(course, forking)}
      label={forking.courseDiagram(course.name)} caption={lengths || course.entryCount > 0 ? <>
        {lengths && <span>{forking.lengths(lengths.shortest, lengths.longest)}</span>}
        {course.entryCount > 0 && <span data-testid="forking-counts-caption">{lengths ? " · " : ""}{forking.countsCaption}</span>}</> : undefined} />}
    <div className={styles.forkingTools}>
      <label htmlFor={id}>{forking.mode}
        <select id={id} value={mode} disabled={saving || !!editingCourseId}
          onChange={event => void ws.saveForkingMode(course.courseId, event.target.value as "BALANCED" | "UNEQUAL")}>
          <option value="BALANCED">{forking.modes.BALANCED}</option><option value="UNEQUAL">{forking.modes.UNEQUAL}</option>
        </select></label>
      <span className={styles.workflowHelp}>{forking.modeHelp[mode]}</span>
      {view?.stored && <Button variant="secondary" aria-label={forking.editForkingLabel(course.name)} disabled={saving || !!editingCourseId}
        onClick={() => ws.startForkingEdit(course.courseId)}>{forking.editForking}</Button>}
      {view && !view.stored && view.convertible && <Button variant="secondary" aria-label={forking.convertLabel(course.name)}
        disabled={saving || !!editingCourseId} onClick={() => ws.startForkingEdit(course.courseId)}>{forking.convert}</Button>}
    </div>
    {view && !view.stored && <p className={styles.workflowHelp}>{view.convertible ? forking.convertHelp(view.addedCount) : forking.derivedHelp}</p>}
    {fairness?.level === "WARNING" && <Notice tone="attention" role="status">{forking.warning(fairness.warningLegs)}</Notice>}
    {fairness?.level === "NOTICE" && <p className={styles.workflowHelp} role="status">{forking.notice}</p>}
    <details open={profile.features.variantsProminent ? true : undefined}>
      <summary>{variantText.showVariants(course.variants.length)}</summary>
      <table className={styles.subTable}>
        <thead><tr><th scope="col">{variantText.variant}</th><th scope="col">{variantText.variantControls}</th>
          {lengths && <th scope="col">{forking.lengthColumn}</th>}
          <th scope="col">{variantText.variantRunners}</th><th scope="col">{variantText.variantReadOut}</th>
          {!view?.stored && <th scope="col"><span className={styles.visuallyHidden}>{text.courseEditAction}</span></th>}</tr></thead>
        <tbody>{course.variants.map(variant => <tr key={variant.code}>
          <th scope="row">{variant.code}</th><td>{variant.controlCodes.join(" ")}</td>
          {lengths && <td>{forking.length(variant.lengthMeters ?? null)}{" "}
            <span className={styles.muted}>{forking.difference(variant.lengthMeters == null ? null : variant.lengthMeters - lengths.shortest)}</span></td>}
          <td>{variant.entryCount}</td><td>{variant.readOutCount}</td>
          {!view?.stored && <td className={styles.rowAction}><Button variant="quiet" aria-label={variantText.editVariantLabel(course.name, variant.code)}
            disabled={saving || !!editingCourseId}
            onClick={() => startCourseEdit(course.courseId, variant.code)}>{variantText.editVariant}</Button></td>}
        </tr>)}</tbody>
      </table>
    </details>
  </div>;
}

function CourseEditor({ ws, courseName }: { ws: Workspace; courseName: string }) {
  const variantText = useTexts(courseVariantsSv, courseVariantsEn);
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { busy, cancelCourseEdit, changeCourseEditControls, courseEditAttempt, courseEditControls, courseEditError,
    courseEditPreview, editingVariantCode, previewCourseEdit, raceId, saveCourseEdit } = ws;
  const inputId = `course-edit-controls-${raceId}`;
  const label = editingVariantCode ? variantText.editVariantLabel(courseName, editingVariantCode) : text.courseEditOpenLabel(courseName);
  return <form className={styles.editor} aria-label={label}
    onSubmit={event => { event.preventDefault(); void saveCourseEdit(); }}>
    {editingVariantCode && <h3>{courseName} · {variantText.editingVariant(editingVariantCode)}</h3>}
    <label htmlFor={inputId}>{text.courseEditControls}</label>
    <input id={inputId} className={styles.controlInput} type="text" inputMode="numeric" value={courseEditControls} maxLength={12000}
      disabled={busy || !!courseEditAttempt} aria-describedby={`${inputId}-help`}
      onChange={event => changeCourseEditControls(event.target.value)} />
    <p id={`${inputId}-help`} className={styles.workflowHelp}>{text.courseEditControlsHelp}</p>
    {courseEditPreview && <section className={styles.review} role="status" aria-live="polite">
      {courseEditPreview.readOutCount === 0 ? <p>{text.courseEditNobodyReadOut}</p> : <p><strong>{text.courseEditSummary(
        courseEditPreview.readOutCount, courseEditPreview.becomesOkCount, courseEditPreview.becomesMispunchedCount,
        courseEditPreview.unchangedCount,
        courseEditPreview.changes.filter(change => change.after === "OVERTIME").length)}</strong></p>}
      {editingVariantCode && <p>{variantText.variantSummaryNote}</p>}
      {courseEditPreview.notRecalculatedCount > 0 && <Notice tone="attention">{text.courseEditNotRecalculated(courseEditPreview.notRecalculatedCount)}</Notice>}
      {courseEditPreview.manualDecisionCount > 0 && <Notice tone="attention">{text.courseEditManualDecisions(courseEditPreview.manualDecisionCount)}</Notice>}
      {courseEditPreview.changes.length > 0 ? <>
        <h3>{text.courseEditChangesTitle}</h3>
        <ul className={styles.changeList}>{courseEditPreview.changes.map(change => <li key={change.entryId}>
          <strong>{change.displayName}</strong> · {change.className} · {text.courseEditStatus[change.before]} → {text.courseEditStatus[change.after]}
        </li>)}</ul>
        <p>{text.courseEditConfirmHelp}</p>
      </> : courseEditPreview.readOutCount > 0 && <p>{text.courseEditNoStatusChange}</p>}
    </section>}
    {courseEditError && <Notice tone="error" role="alert">{courseEditError}</Notice>}
    <div className={styles.actions}>
      <Button variant="secondary" disabled={busy || !!courseEditAttempt} onClick={() => void previewCourseEdit()}>{text.courseEditPreview}</Button>
      <Button variant="primary" type="submit" disabled={busy}>{text.courseEditSave}</Button>
      {!courseEditAttempt && <Button variant="quiet" disabled={busy} onClick={cancelCourseEdit}>{text.courseEditCancel}</Button>}
    </div>
  </form>;
}

/** Namn (ägaren 2026-11-08), längd och stigning i meter (PLAN.md steg 25). Påverkar inga resultat och sparas direkt. */
function CourseDetailsEditor({ ws, courseName }: { ws: Workspace; courseName: string }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn);
  const { busy, cancelCourseDetails, changeCourseDetails, detailsClimb, detailsErrors, detailsLength, detailsName, saveCourseDetails } = ws;
  return <form className={styles.editor} aria-label={text.courseDetailsOpenLabel(courseName)} noValidate
    onSubmit={event => { event.preventDefault(); void saveCourseDetails(); }}>
    <div className={styles.fieldRow}>
      <Field label={text.courseDetailsName} error={detailsErrors.name}>
        <input autoComplete="off" value={detailsName} maxLength={160} disabled={busy} data-testid="course-details-name"
          onChange={event => changeCourseDetails({ name: event.target.value })} /></Field>
      <Field label={text.courseLength} error={detailsErrors.length} className={styles.narrowField}>
        <input inputMode="numeric" autoComplete="off" value={detailsLength} maxLength={8} disabled={busy}
          onChange={event => changeCourseDetails({ length: event.target.value })} /></Field>
      <Field label={text.courseClimb} error={detailsErrors.climb} className={styles.narrowField}>
        <input inputMode="numeric" autoComplete="off" value={detailsClimb} maxLength={6} disabled={busy}
          onChange={event => changeCourseDetails({ climb: event.target.value })} /></Field>
    </div>
    <p className={styles.workflowHelp}>{text.courseDetailsHelp}</p>
    <div className={styles.actions}>
      <Button variant="primary" type="submit" disabled={busy}>{text.courseDetailsSave}</Button>
      <Button variant="quiet" disabled={busy} onClick={cancelCourseDetails}>{text.courseEditCancel}</Button>
    </div>
  </form>;
}
