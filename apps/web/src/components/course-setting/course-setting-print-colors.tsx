"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PrintJob } from "@o-tid/contracts";
import {
  BUILT_IN_PRINT_PROFILES, hasPaperAdjust, numberOutlineOf, numbersOnTopOf, parsePrintProfile, passagesOnTopOf, PURPLE_PEN_COURSE, withPaper, type CourseSettingEdit, type PressNorm,
  type PrintProfile
} from "@o-tid/course-setting";
import type { ColorUsage, MapColor } from "@o-tid/map-file";
import { printColorsEn } from "../../i18n/course-setting-print-more-en";
import { printColorsSv } from "../../i18n/course-setting-print-colors-sv";
import { downloadText } from "../../lib/course-setting-api";
import { approvalEdits, cssOfCmyk } from "../../lib/course-setting-bl-proposal";
import {
  blChoices, colorRows, colorStatus, courseChanged, courseSideCells, fillMissing, fillProfile, missingDecisions, sourceOf, stalePdfCount, withBlRow, withColor, withCourse,
  withCourseSide, withoutHand, workingCopy, type FillSource
} from "../../lib/course-setting-color-table";
import { prepareImportedProfile } from "../../lib/course-setting-print-settings";
import { useTexts } from "../language-provider";
import { PrinterPaper } from "../print-link/print-link-paper";
import { NumberOutlineField } from "./course-setting-number-outline";
import { PrinterColorTable } from "../print-link/print-link-table";
import { Button, Notice } from "../ui";
import styles from "./course-setting-print-page.module.css";

/** Profilen utan ett valfritt fält (papperet, normen). */
const withoutKey = (profile: PrintProfile, key: "paper" | "pressNorm" | "numberOutlineMm") => Object.fromEntries(Object.entries(profile).filter(([name]) => name !== key)) as unknown as PrintProfile;

/** Fälten sparas när man slutat skriva en stund (som tryckarens tabell); val och kryssrutor sparas direkt. */
const SAVE_DELAY_MS = 800;

/**
 * ADR-0215, tillägg 2026-11-30: "Färger för tryck" som tryckarens tabell (ADR-0231). Överst en statusrad som alltid säger vad
 * som gäller, under den «Fyll i från» (kartfilen, BL skog, BL sprint eller en profil sparad i tävlingen), tabellen med en kolumn
 * för BL-raden, färgordningen, papperet och hela kartan före och efter. Allt sparas i tävlingens profil; kartfilen ändras aldrig.
 */
export function PrintColors({ saved, profile, colors, usage, norm, detectedNorm, readOnly, onSelect, onSave, jobs = [], compare }: {
  saved: readonly PrintProfile[]; profile: PrintProfile; colors: readonly MapColor[]; usage: ReadonlyMap<number, ColorUsage>;
  /** Normen som gäller och den som kartan ger (ADR-0211 beslut 3). */
  norm: PressNorm; detectedNorm: PressNorm;
  readOnly: boolean; onSelect: (id: string) => void; onSave: (edits: CourseSettingEdit[]) => Promise<boolean>;
  /** Tävlingens PDF-jobb: klara PDF:er med äldre färger sägs under statusraden. */
  jobs?: readonly Pick<PrintJob, "status" | "profileKey">[] | undefined;
  /** Hela kartan före och efter (ritas av sidan), visas när rutan öppnas. */
  compare?: ReactNode;
}) {
  const text = useTexts(printColorsSv, printColorsEn);
  const [draft, setDraft] = useState<PrintProfile>();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const [compareOpen, setCompareOpen] = useState(false);
  const pending = useRef<PrintProfile | undefined>(undefined);
  const saving = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!pending.current && !saving.current) setDraft(undefined); }, [profile]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const active = draft ?? profile;

  async function flush() {
    window.clearTimeout(timer.current);
    const next = pending.current;
    if (!next || saving.current) return;
    pending.current = undefined;
    saving.current = true;
    let ok = false;
    try { ok = await onSave(approvalEdits(next)); } finally { saving.current = false; }
    setMessage(ok ? { tone: "ok", text: text.saved } : { tone: "error", text: text.saveFailed });
    if (pending.current) { void flush(); return; }
    setDraft(undefined);
  }
  /** En ändring av tävlingens profil (en färdig kopieras först); `now` = spara direkt, annars när man slutat skriva. */
  const commit = (next: PrintProfile, now: boolean) => {
    if (readOnly) return;
    setDraft(next);
    pending.current = next;
    window.clearTimeout(timer.current);
    if (now) void flush(); else timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  const change = (next: (current: PrintProfile) => PrintProfile, now = false) => commit(next(workingCopy(active)), now);
  const select = (id: string) => {
    window.clearTimeout(timer.current);
    pending.current = undefined;
    setDraft(undefined);
    setMessage(undefined);
    onSelect(id);
  };

  const status = colorStatus(active);
  const source = sourceOf(active);
  const rows = useMemo(() => colorRows(active, colors, usage), [active, colors, usage]);
  const choices = useMemo(() => blChoices(active, colors, usage), [active, colors, usage]);
  const sideCells = useMemo(() => courseSideCells(active, colors, usage, norm), [active, colors, usage, norm]);
  const missing = useMemo(() => colors.length > 0 ? missingDecisions(active, colors, usage) : 0, [active, colors, usage]);
  const stale = useMemo(() => stalePdfCount(jobs, profile), [jobs, profile]);
  const byId = useMemo(() => new Map(colors.map(color => [color.id, color])), [colors]);
  const others = saved.filter(item => !sourceOf(item) && item.id !== active.id && !BUILT_IN_PRINT_PROFILES.some(builtIn => builtIn.id === item.id));
  const fitsBl: FillSource = norm === "ISSPROM" ? "BL_SPRINT" : "BL_FOREST";
  const fillOptions: FillSource[] = ["FILE", fitsBl, fitsBl === "BL_FOREST" ? "BL_SPRINT" : "BL_FOREST"];
  const sourceLabel = (item: FillSource) => item === "FILE" ? text.fillFile : item === "BL_FOREST" ? text.fillBlForest : text.fillBlSprint;

  function fill(value: string) {
    const wanted = fillOptions.find(item => item === value);
    if (!wanted) { select(value); return; }
    if (status.hand > 0 && !window.confirm(text.confirmFill(sourceLabel(wanted), status.hand))) return;
    const next = fillProfile(active, wanted, colors, usage);
    if (BUILT_IN_PRINT_PROFILES.some(item => item.id === next.id)) select(next.id); else commit(next, true);
  }
  async function importFile(chosen: File | undefined) {
    if (!chosen) return;
    try {
      const parsed = parsePrintProfile(await chosen.text());
      commit(prepareImportedProfile(parsed, new Set([...BUILT_IN_PRINT_PROFILES, ...saved].map(item => item.id))), true);
    } catch (error) { setMessage({ tone: "error", text: (error as Error).message }); }
    finally { if (file.current) file.current.value = ""; }
  }

  const normOrdered = active.courseLayer === "REFERENCE";
  const numbersTop = numbersOnTopOf(active);
  const passagesTop = passagesOnTopOf(active);
  const orderHelp = norm === "ISOM" && !numbersTop ? text.orderHelpIsomNumbersLow : text.orderHelp[norm];
  const paper = active.paper;
  return <section id="print-colors" className={styles.panel} aria-labelledby="print-colors-heading" data-testid="print-profile" data-source={source ?? "OTHER"}>
    <h2 id="print-colors-heading" className={styles.colorBarTitle}>{text.heading}</h2>
    <div className={styles.stack} role="status">
      <strong data-testid="print-profile-status">{text.status(source ? text.sourceName[source] : text.other(active.name), status.hand)}</strong>
      {stale > 0 && <Notice tone="attention"><p data-testid="print-colors-stale">{text.stalePdfs(stale)}</p></Notice>}
      {missing > 0 && <p data-testid="print-colors-missing">{text.missing(missing)}{" "}
        {!readOnly && <Button variant="quiet" onClick={() => commit(fillMissing(workingCopy(active), colors, usage), true)}>{text.fillMissing}</Button>}</p>}
      <p className={styles.muted}>{text.printerFollows}</p>
    </div>
    {message && <Notice tone={message.tone === "ok" ? "ok" : "error"} role="status"><p>{message.text}</p></Notice>}
    <div className={styles.colorBar}>
      <label className={styles.field}>{text.fillFrom}
        <select value={source ?? active.id} disabled={readOnly} onChange={event => fill(event.target.value)} data-testid="print-colors-fill">
          {fillOptions.map(item => <option key={item} value={item}>{sourceLabel(item)}{item === fitsBl ? ` (${text.fitsMap})` : ""}</option>)}
          {!source && <option value={active.id}>{text.other(active.name)}</option>}
          {others.length > 0 && <optgroup label={text.savedGroup}>{others.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
        </select></label>
    </div>
    <p className={styles.muted}>{text.fillHelp}</p>
    {paper && hasPaperAdjust(paper) && <PrinterPaper paper={paper} changed onChange={next => change(current => {
      return next ? { ...current, paper: next } : withoutKey(current, "paper");
    })} />}
    {colors.length === 0 ? <p className={styles.muted}>{text.noColors}</p>
      : <PrinterColorTable testId="print-profile-colors" readOnly={readOnly} help={text.tableHelp} rows={rows}
        course={{ before: PURPLE_PEN_COURSE.cmyk, beforeShown: PURPLE_PEN_COURSE.cmyk, cmyk: active.course.cmyk, after: withPaper(active.course.cmyk, paper),
          changed: courseChanged(active) }}
        onCourse={cmyk => change(current => withCourse(current, cmyk))}
        onColor={(row, cmyk, lighten) => change(current => withColor(current, { ocadId: row.ocadId, name: row.name, cmyk: row.before }, cmyk, lighten ?? 0), cmyk === null)}
        onResetAll={() => change(current => withoutHand(current), true)}
        sides={normOrdered && sideCells.size > 0 ? {
          of: row => sideCells.get(row.ocadId) ?? { value: undefined, defaultSide: undefined },
          onChange: (row, side) => change(current => withCourseSide(current, row.ocadId, side, sideCells.get(row.ocadId)?.defaultSide), true)
        } : undefined}
        extra={active.reference ? {
          header: text.blColumn, course: <span className={styles.muted}>–</span>,
          cell: row => {
            const choice = choices.get(row.ocadId);
            const color = byId.get(row.ocadId);
            if (!choice || !color) return <span className={styles.muted}>{text.blNone}</span>;
            return <span className={styles.row}>
              {choice.current && <span className={styles.swatch} aria-hidden="true"
                style={{ background: cssOfCmyk(choice.options.find(item => item.id === choice.current)?.cmyk ?? row.before) }} />}
              <select value={choice.current ?? ""} aria-label={text.blLabel(row.name)} data-testid={`print-colors-bl-${row.ocadId}`}
                onChange={event => change(current => withBlRow(current, color, usage, event.target.value || null), true)}>
                <option value="">{text.blNone}</option>
                {choice.options.map(item => <option key={item.id} value={item.id}>{item.name}{item.id === choice.proposed ? ` (${text.blProposed})` : ""}</option>)}
              </select></span>;
          }
        } : undefined} />}
    <fieldset className={styles.row} disabled={readOnly} data-testid="print-colors-order">
      <legend>{text.orderHeading}</legend>
      <label className={styles.check}><input type="checkbox" checked={normOrdered} data-testid="bl-course-layer"
        onChange={event => change(current => ({ ...current, courseLayer: event.target.checked ? "REFERENCE" : "TOP" }), true)} />{text.normOrder}</label>
      <label className={styles.field}>{text.norm}
        <select value={active.pressNorm ?? ""} disabled={readOnly || !normOrdered} data-testid="print-colors-norm"
          onChange={event => change(current => {
            return event.target.value ? { ...current, pressNorm: event.target.value as PressNorm } : withoutKey(current, "pressNorm");
          }, true)}>
          <option value="">{text.normAuto(text.norms[detectedNorm])}</option>
          <option value="ISOM">{text.norms.ISOM}</option>
          <option value="ISSPROM">{text.norms.ISSPROM}</option>
        </select></label>
      {norm === "ISOM" && <label className={styles.check}><input type="checkbox" checked={numbersTop} disabled={readOnly || !normOrdered}
        data-testid="print-colors-numbers-top" onChange={event => change(current => ({ ...current, numbersOnTop: event.target.checked }), true)} />{text.numbersOnTop}</label>}
      {norm === "ISOM" && <label className={styles.check}><input type="checkbox" checked={passagesTop} disabled={readOnly || !normOrdered}
        data-testid="print-colors-passages-top" onChange={event => change(current => ({ ...current, passagesOnTop: event.target.checked }), true)} />{text.passagesOnTop}</label>}
      <NumberOutlineField value={numberOutlineOf(active)} disabled={readOnly} label={text.numberOutline} widthLabel={text.numberOutlineWidth}
        onChange={value => change(current => value > 0 ? { ...current, numberOutlineMm: value } : withoutKey(current, "numberOutlineMm"), true)} />
    </fieldset>
    <p className={styles.muted} data-testid="print-colors-order-help">{normOrdered ? orderHelp : text.orderTop}</p>
    {normOrdered && sideCells.size > 0 && <p className={styles.muted} data-testid="print-colors-sides-help">{text.sidesHelp}</p>}
    {compare && <details onToggle={event => setCompareOpen(event.currentTarget.open)} data-testid="print-colors-compare">
      <summary>{text.compare}</summary>
      {compareOpen && compare}
    </details>}
    <details data-testid="print-colors-more">
      <summary>{text.more}</summary>
      <div className={styles.row}>
        <Button variant="secondary" onClick={() => downloadText(`${active.id}.json`, JSON.stringify(active, null, 2), "application/json")}>{text.export}</Button>
        {!readOnly && <><Button variant="secondary" onClick={() => file.current?.click()}>{text.import}</Button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={event => void importFile(event.target.files?.[0])} /></>}
      </div>
    </details>
  </section>;
}
