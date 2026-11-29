"use client";

import { useMemo, useState } from "react";
import { raceAdministratorEn } from "../../i18n/workspace-admin-en";
import { useTexts } from "../language-provider";
import type { CourseEditListResponse, CourseForkingItem } from "@o-tid/contracts";
import { courseForkingFairness, forkingLetters, generateForkingVariants, validateCourseForking, type CourseForking } from "@o-tid/domain";
import styles from "../race-administrator-workspace.module.css";
import { raceAdministratorSv } from "../../i18n/race-administrator-sv";
import type { DiagramTarget } from "../../lib/forking-diagram";
import { Button, Field, Notice } from "../ui";
import { ForkingDiagram } from "../forking/forking-diagram";
import type { Workspace } from "./workspace-state";

type CourseRow = CourseEditListResponse["courses"][number];

const codesOf = (value: string) => value.trim().split(/[\s,]+/).filter(Boolean);
const parseCodes = (value: string) => codesOf(value).map(Number).filter(code => Number.isInteger(code) && code > 0 && code <= 2_147_483_647);
const nameOf = (item: CourseForkingItem | undefined, fallback: string) =>
  item?.kind === "CONTROL" ? String(item.code) : item?.kind === "LOOP" ? String(item.center) : fallback;

/**
 * Steg 49: gafflingarna på en bana som bild och fält. I bilden väljer man en kontroll (lägg till fjäril, ta bort) eller en
 * sträcka (lägg till gaffling eller kontroll); varje alternativ och slinga har ett fält med kontrollkoder. Varianterna
 * räknas fram direkt och sparas genom "Redigera bana" (besked först när resultat ändras).
 */
export function ForkingEditor({ ws, course }: { ws: Workspace; course: CourseRow }) {
  const text = useTexts(raceAdministratorSv, raceAdministratorEn), forking = ws.forkingText;
  const { busy, cancelCourseEdit, changeCourseEditForking, changeCourseEditForkingMode, courseEditAttempt, courseEditError, courseEditForking,
    courseEditForkingMode: mode, courseEditForkingOriginal, courseEditPreview, previewCourseEdit, saveCourseEdit, saveForkingMode } = ws;
  const items = useMemo(() => courseEditForking ?? [], [courseEditForking]);
  const [selected, setSelected] = useState<DiagramTarget>();
  const [newCode, setNewCode] = useState("");
  const [codeError, setCodeError] = useState("");
  // Fältens text per alternativ ("item.branch"), så att en halvskriven kod står kvar medan man skriver.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // ADR-0175, tillägg 2026-11-12 (b): bokstäver som tagits bort (förut eller nu) delas inte ut till ett nytt alternativ,
  // samma regel som servern (`withAssignedForkingLetters`), så att varianterna här blir de som sparas.
  const draft = useMemo((): CourseForking => {
    const kept = new Set(items.flatMap(item => item.kind === "CONTROL" ? [] : (item.letters ?? []).filter((letter): letter is string => letter !== null)));
    const before = course.forking ? forkingLetters({ items: course.forking.items, retiredLetters: course.forking.retiredLetters }).flatMap(own => own ?? []) : [];
    return { items, retiredLetters: [...new Set([...(course.forking?.retiredLetters ?? []), ...before])].filter(letter => !kept.has(letter)) };
  }, [items, course.forking]);
  const letters = useMemo(() => forkingLetters(draft), [draft]);
  const problems = useMemo(() => validateCourseForking(draft), [draft]);
  const generated = useMemo(() => problems.length === 0 ? generateForkingVariants(draft) : [], [draft, problems]);
  // Användartestet 2026-11-12: varningen följer gafflingssättet som valts här, också före första sparandet.
  const fairness = useMemo(() => generated.length > 1 ? courseForkingFairness({ mode,
    variants: generated, forking: draft }) : undefined, [generated, draft, mode]);
  const modeId = `forking-edit-mode-${course.courseId}`;
  /** Bara gafflingssättet är ändrat (samma sparade struktur): sparas direkt och redigeringen stängs. */
  const onlyMode = courseEditForkingOriginal !== "" && JSON.stringify(items) === courseEditForkingOriginal && mode !== (course.forkingMode ?? "BALANCED");
  const submit = async () => {
    if (onlyMode) { if (await saveForkingMode(course.courseId, mode)) cancelCourseEdit(); return; }
    await saveCourseEdit();
  };
  const locked = busy || !!courseEditAttempt;
  const change = (next: CourseForkingItem[]) => {
    setDrafts({});
    setSelected(undefined); setCodeError("");
    changeCourseEditForking(next);
  };
  const replace = (index: number, item: CourseForkingItem | null, insert = false) => {
    const next = [...items];
    if (insert && item) next.splice(index, 0, item); else if (item) next[index] = item; else next.splice(index, 1);
    change(next);
  };
  const branchesOf = (item: CourseForkingItem) => item.kind === "FORK" ? item.branches : item.kind === "LOOP" ? item.loops : [];
  /** Alternativen med sina bokstäver (ett borttaget tar med sig sin bokstav, ett nytt får null = nästa lediga). */
  const withBranches = (item: CourseForkingItem, branches: number[][], own = item.kind === "CONTROL" ? undefined : item.letters): CourseForkingItem =>
    item.kind === "FORK" ? { ...item, branches, letters: own } : item.kind === "LOOP" ? { ...item, loops: branches, letters: own } : item;
  const setBranch = (index: number, branch: number, value: string) => {
    const item = items[index]!;
    setDrafts({ ...drafts, [`${index}.${branch}`]: value });
    const next = [...items];
    next[index] = withBranches(item, branchesOf(item).map((codes, position) => position === branch ? parseCodes(value) : [...codes]));
    setSelected(undefined);
    changeCourseEditForking(next);
  };
  const addControl = (before: number) => {
    const code = Number(newCode.trim());
    if (!/^\d+$/.test(newCode.trim()) || !Number.isInteger(code) || code <= 0) { setCodeError(forking.invalidCode); return; }
    setNewCode("");
    replace(before, { kind: "CONTROL", code }, true);
  };
  const forkCount = (index: number) => items.slice(0, index + 1).filter(item => item.kind !== "CONTROL").length;
  const selectedItem = selected && selected.kind !== "LEG" ? items[selected.item] : undefined;
  const preview = courseEditPreview;
  return <form className={styles.editor} aria-label={forking.editorTitle(course.name)} noValidate
    onSubmit={event => { event.preventDefault(); void submit(); }}>
    <h3>{forking.editorTitle(course.name)}</h3>
    <p className={styles.workflowHelp}>{forking.editorHelp} {forking.lettersKept}</p>
    <div className={styles.forkingTools}>
      <label htmlFor={modeId}>{forking.mode}
        <select id={modeId} value={mode} disabled={locked} data-testid="forking-edit-mode"
          onChange={event => changeCourseEditForkingMode(event.target.value as "BALANCED" | "UNEQUAL")}>
          <option value="BALANCED">{forking.modes.BALANCED}</option><option value="UNEQUAL">{forking.modes.UNEQUAL}</option>
        </select></label>
      <span className={styles.workflowHelp}>{forking.modeHelp[mode]}</span>
    </div>
    <ForkingDiagram items={items} letters={letters} label={forking.courseDiagram(course.name)} selected={selected}
      onSelect={target => { setSelected(target); setCodeError(""); }} />
    <section className={styles.forkingSelection} aria-label={forking.title} aria-live="polite">
      {!selected && <p className={styles.workflowHelp}>{forking.selectionHelp}</p>}
      {selected?.kind === "LEG" && <>
        <strong>{forking.legButton(nameOf(items[selected.before - 1], forking.start), nameOf(items[selected.before], forking.finish))}</strong>
        <div className={styles.actions}>
          <Button variant="secondary" disabled={locked} onClick={() => replace(selected.before, { kind: "FORK", branches: [[], []] }, true)}>
            {forking.addFork(nameOf(items[selected.before - 1], forking.start), nameOf(items[selected.before], forking.finish))}</Button>
        </div>
        <div className={styles.fieldRow}>
          <Field label={forking.addControlCode} error={codeError} className={styles.narrowField}>
            <input inputMode="numeric" autoComplete="off" value={newCode} maxLength={10} disabled={locked}
              onChange={event => { setNewCode(event.target.value); setCodeError(""); }} /></Field>
          <Button variant="secondary" disabled={locked} onClick={() => addControl(selected.before)}>{forking.addControl}</Button>
        </div>
      </>}
      {selected?.kind === "CONTROL" && selectedItem?.kind === "CONTROL" && <>
        <strong>{forking.controlButton(selectedItem.code, false)}</strong>
        <div className={styles.actions}>
          <Button variant="secondary" disabled={locked}
            onClick={() => replace(selected.item, { kind: "LOOP", center: selectedItem.code, loops: [[], []] })}>{forking.addLoop(selectedItem.code)}</Button>
          <Button variant="quiet" disabled={locked || items.length <= 1} onClick={() => replace(selected.item, null)}>
            {forking.removeControl(selectedItem.code)}</Button>
        </div>
      </>}
      {selected?.kind === "CONTROL" && selectedItem?.kind === "LOOP" && <>
        <strong>{forking.controlButton(selectedItem.center, true)}</strong>
        <div className={styles.actions}><Button variant="quiet" disabled={locked}
          onClick={() => replace(selected.item, { kind: "CONTROL", code: selectedItem.center })}>{forking.removeLoop}</Button></div>
      </>}
      {selected?.kind === "BRANCH" && <p>{forking.branchButton(letters[selected.item]?.[selected.branch] ?? "", selectedItem?.kind === "LOOP")}:
        {" "}{forking.branchHelp}</p>}
    </section>
    {items.map((item, index) => {
      if (item.kind === "CONTROL") return null;
      const own = letters[index] ?? [];
      const branches = branchesOf(item);
      const loop = item.kind === "LOOP";
      const legend = loop ? forking.loopLegend(item.center, own.join(", ")) : forking.forkLegend(forkCount(index), own.join(", "));
      return <fieldset key={`${index}-${item.kind}`} className={styles.forkingItem}>
        <legend>{legend}</legend>
        <div className={styles.forkingBranches}>{branches.map((codes, branch) => {
          const letter = own[branch] ?? String(branch + 1);
          const focus = selected?.kind === "BRANCH" && selected.item === index && selected.branch === branch;
          return <div key={branch} className={styles.forkingBranch} data-selected={focus || undefined}>
            <Field label={loop ? forking.loopField(letter) : forking.branchField(letter)}>
              <input inputMode="numeric" autoComplete="off" disabled={locked} maxLength={4000} autoFocus={focus}
                value={drafts[`${index}.${branch}`] ?? codes.join(" ")} onChange={event => setBranch(index, branch, event.target.value)} /></Field>
            {branches.length > 2 && <Button variant="quiet" disabled={locked} aria-label={`${forking.removeBranch(letter)} (${legend})`}
              onClick={() => replace(index, withBranches(item, branches.filter((_codes, position) => position !== branch).map(list => [...list]),
                item.letters?.filter((_letter, position) => position !== branch)))}>
              {forking.removeBranch(letter)}</Button>}
          </div>;
        })}</div>
        <div className={styles.actions}>
          {branches.length < 4 && <Button variant="secondary" disabled={locked}
            onClick={() => replace(index, withBranches(item, [...branches.map(list => [...list]), []], item.letters && [...item.letters, null]))}>{loop ? forking.addLoopBranch : forking.addBranch}</Button>}
          <Button variant="quiet" disabled={locked} onClick={() => replace(index, loop ? { kind: "CONTROL", code: item.center } : null)}>
            {loop ? forking.removeLoop : forking.removeFork}</Button>
        </div>
      </fieldset>;
    })}
    <section className={styles.forkingVariants} aria-label={forking.generatedTitle}>
      <h4>{forking.generatedTitle}</h4>
      {problems.length > 0 ? <p className={styles.muted}>{forking.problem(problems[0]!)}</p>
        : generated.length === 0 ? <p className={styles.muted}>{forking.noForks}</p> : <>
          <p>{forking.generated(generated.length)}</p>
          <ul className={styles.changeList}>{generated.map(variant => <li key={variant.code}>
            <strong>{variant.code}</strong> {variant.controlCodes.join(" ")}</li>)}</ul>
        </>}
      {fairness?.level === "WARNING" && <Notice tone="attention" role="status">{forking.warning(fairness.warningLegs)}</Notice>}
      {fairness?.level === "NOTICE" && <p className={styles.workflowHelp}>{forking.notice}</p>}
    </section>
    {preview && <section className={styles.review} role="status" aria-live="polite">
      {preview.forking && <p>{forking.previewForking(preview.forking.variants.length, preview.forking.removedCodes.length,
        preview.forking.renamedEntryCount, preview.forking.reassignedEntryCount)}</p>}
      {preview.forking?.changedCodes && <p data-testid="forking-changed">{forking.previewChanged(preview.forking.changedCodes)}</p>}
      {preview.forking?.entryChanges && <>
        <h4>{forking.entryChangesTitle}</h4>
        <ul className={styles.changeList} data-testid="forking-entry-changes">{preview.forking.entryChanges.map(row => <li key={row.entryId}>
          {forking.entryChange(row.displayName, row.className, row.leg, row.before, row.after, row.newControls, false)}</li>)}</ul>
      </>}
      {preview.forking?.excludedCodes && <p data-testid="forking-excluded">{forking.previewExcluded(preview.forking.excludedCodes)}</p>}
      {preview.forking?.staleExcludedCodes && <Notice tone="attention" role="status"><span data-testid="forking-stale-excluded">
        {forking.previewStaleExcluded(preview.forking.staleExcludedCodes)}</span></Notice>}
      {preview.readOutCount === 0 ? <p>{text.courseEditNobodyReadOut}</p> : <p><strong>{text.courseEditSummary(
        preview.readOutCount, preview.becomesOkCount, preview.becomesMispunchedCount, preview.unchangedCount,
        preview.changes.filter(row => row.after === "OVERTIME").length)}</strong></p>}
      {preview.manualDecisionCount > 0 && <Notice tone="attention">{text.courseEditManualDecisions(preview.manualDecisionCount)}</Notice>}
      {preview.changes.length > 0 ? <>
        <h3>{text.courseEditChangesTitle}</h3>
        <ul className={styles.changeList}>{preview.changes.map(row => <li key={row.entryId}>
          <strong>{row.displayName}</strong> · {row.className} · {text.courseEditStatus[row.before]} → {text.courseEditStatus[row.after]}</li>)}</ul>
        <p>{text.courseEditConfirmHelp}</p>
      </> : preview.readOutCount > 0 && <p>{text.courseEditNoStatusChange}</p>}
    </section>}
    {courseEditError && <Notice tone="error" role="alert">{courseEditError}</Notice>}
    <div className={styles.actions}>
      <Button variant="secondary" disabled={locked || onlyMode} onClick={() => void previewCourseEdit()}>{text.courseEditPreview}</Button>
      <Button variant="primary" type="submit" disabled={busy}>{text.courseEditSave}</Button>
      {!courseEditAttempt && <Button variant="quiet" disabled={busy} onClick={cancelCourseEdit}>{text.courseEditCancel}</Button>}
    </div>
  </form>;
}
