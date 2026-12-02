"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Cmyk100, CourseSide } from "@o-tid/course-setting";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import { cssOfCmyk } from "../../lib/course-setting-bl-proposal";
import { parsePercent, percentText, type PrinterColorRow } from "../../lib/print-link-colors";
import { useLanguage, useTexts } from "../language-provider";
import { Button, Table, numeric } from "../ui";
import styles from "./print-link-page.module.css";

const CHANNELS = ["c", "m", "y", "k"] as const;
type Channel = typeof CHANNELS[number];

/**
 * Ett procentfält i tabellen: text som skrivs (komma eller punkt, högst en decimal), pil upp och ner ±1 (med skift ±10).
 * Ett ogiltigt värde markeras och sparas inte; ett giltigt går direkt till tabellen.
 */
function PercentField({ value, label, signed = false, onChange, testId }: { value: number; label: string; signed?: boolean;
  onChange: (value: number) => void; testId?: string | undefined }) {
  const language = useLanguage();
  const text = useTexts(printLinkSv.table, printLinkEn.table);
  const [shown, setShown] = useState(percentText(value, language));
  useEffect(() => { if (parsePercent(shown, signed) !== value) setShown(percentText(value, language)); }, [value]);
  const invalid = parsePercent(shown, signed) === undefined;
  const change = (next: string) => { setShown(next); const parsed = parsePercent(next, signed); if (parsed !== undefined) onChange(parsed); };
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const step = (event.shiftKey ? 10 : 1) * (event.key === "ArrowUp" ? 1 : -1);
    const next = Math.round(Math.max(signed ? -100 : 0, Math.min(100, (parsePercent(shown, signed) ?? value) + step)) * 10) / 10;
    change(percentText(next, language));
  };
  return <input className={styles.percent} type="text" inputMode="decimal" value={shown} aria-label={label} aria-invalid={invalid || undefined}
    title={invalid ? text.invalid : undefined} onChange={event => change(event.target.value)} onKeyDown={keyDown}
    onBlur={() => { if (!invalid) setShown(percentText(value, language)); }} data-testid={testId} />;
}

function Swatch({ cmyk, label }: { cmyk: Cmyk100; label: string }) {
  return <span className={styles.swatch} style={{ background: cssOfCmyk(cmyk) }} role="img" aria-label={label} />;
}

/** Kolumnen «Banan» (ADR-0215, tillägg 2026-12-02): det som gäller (`value`) och normens förval (`defaultSide`, saknas = okänt). */
export interface CourseSideCell { readonly value: CourseSide | undefined; readonly defaultSide: CourseSide | undefined }

/**
 * Över eller under banan för en kartfärg. Förvalet står som «Över (förval)»; utan känt förval finns «Förval» som eget val.
 * `onChange` får sidan som valts (null = «Förval»); den som äger profilen avgör om valet sparas eller tas bort.
 */
export function CourseSideSelect({ name, cell, onChange, testId }: { name: string; cell: CourseSideCell; onChange: (side: CourseSide | null) => void;
  testId?: string | undefined }) {
  const text = useTexts(printLinkSv.table, printLinkEn.table);
  const shown = cell.value ?? cell.defaultSide ?? "";
  const label = (side: CourseSide) => `${side === "OVER" ? text.over : text.under}${side === cell.defaultSide ? ` (${text.sideDefault})` : ""}`;
  return <select value={shown} aria-label={text.sideLabel(name)} data-testid={testId}
    data-changed={(cell.defaultSide !== undefined && shown !== cell.defaultSide) || undefined}
    onChange={event => onChange(event.target.value === "OVER" || event.target.value === "UNDER" ? event.target.value : null)}>
    {cell.defaultSide === undefined && <option value="">{text.sideUnknown}</option>}
    <option value="OVER">{label("OVER")}</option>
    <option value="UNDER">{label("UNDER")}</option>
  </select>;
}

/** Banans rad: `before`/`cmyk` som i fälten, `beforeShown`/`after` med papperet (färgrutorna). */
export interface CourseRow { readonly before: Cmyk100; readonly beforeShown: Cmyk100; readonly cmyk: Cmyk100; readonly after: Cmyk100; readonly changed: boolean }

/**
 * ADR-0231: färgtabellen som i OCAD (Karta → Färger): Nr, färgrutor före och efter, Namn, C M Y K och ljushet. Första raden är
 * banans violett; sedan kartans färger, överst i kartan först. Ändrade rader är markerade och har «Återställ».
 */
export function PrinterColorTable({ course, rows, onCourse, onColor, onResetAll, extra, sides, help, testId = "print-link-colors", readOnly = false }: {
  course: CourseRow; rows: readonly PrinterColorRow[];
  onCourse: (cmyk: Cmyk100 | null) => void; onColor: (row: PrinterColorRow, cmyk: Cmyk100 | null, lighten?: number) => void; onResetAll: () => void;
  /** ADR-0215 (2026-11-30): arrangörens tabell har en kolumn till (BL-rad) och en egen hjälptext. */
  extra?: { readonly header: string; readonly course: ReactNode; readonly cell: (row: PrinterColorRow) => ReactNode } | undefined;
  /** Kolumnen «Banan» (2026-12-02), bara när banan ligger i normens färgordning; saknas = ingen kolumn. */
  sides?: { readonly of: (row: PrinterColorRow) => CourseSideCell; readonly onChange: (row: PrinterColorRow, side: CourseSide | null) => void } | undefined;
  help?: string | undefined; testId?: string | undefined; readOnly?: boolean | undefined;
}) {
  const text = useTexts(printLinkSv.table, printLinkEn.table);
  const language = useLanguage();
  const fmt = (cmyk: Cmyk100) => CHANNELS.map(channel => percentText(cmyk[channel], language)).join("/");
  const anyChanged = course.changed || rows.some(row => row.changed);
  const set = (cmyk: Cmyk100, channel: Channel, value: number): Cmyk100 => ({ ...cmyk, [channel]: value });
  return <div className={styles.tableArea}>
    <fieldset className={styles.tableFields} disabled={readOnly}>
    <Table className={styles.colors} data-testid={testId}>
      <thead><tr>
        <th scope="col" className={numeric}>{text.number}</th><th scope="col">{text.before}</th><th scope="col">{text.after}</th>
        <th scope="col">{text.name}</th>
        {CHANNELS.map(channel => <th key={channel} scope="col" className={numeric}>{channel.toUpperCase()}</th>)}
        <th scope="col" className={numeric} title={text.lightenHelp}>{text.lighten}</th>
        {sides && <th scope="col" title={text.sideHelp}>{text.side}</th>}
        {extra && <th scope="col">{extra.header}</th>}
        <th scope="col"><span className={styles.hiddenText}>{text.reset}</span></th>
      </tr></thead>
      <tbody>
        <tr data-changed={course.changed || undefined} data-testid="print-link-course-row">
          <td className={numeric}>–</td>
          <td><Swatch cmyk={course.beforeShown} label={`${text.before} ${fmt(course.beforeShown)}`} /></td>
          <td><Swatch cmyk={course.after} label={`${text.after} ${fmt(course.after)}`} /></td>
          <th scope="row">{text.course}{course.changed && <span className={styles.changed}> {text.changed}</span>}</th>
          {CHANNELS.map(channel => <td key={channel} className={numeric}>
            <PercentField value={course.cmyk[channel]} label={text.field(text.course, channel.toUpperCase())}
              onChange={value => onCourse(set(course.cmyk, channel, value))} /></td>)}
          <td className={numeric}><span className={styles.muted}>–</span></td>
          {sides && <td><span className={styles.muted}>–</span></td>}
          {extra && <td>{extra.course}</td>}
          <td>{course.changed && <Button variant="quiet" onClick={() => onCourse(null)}>{text.reset}</Button>}</td>
        </tr>
        {rows.map(row => <tr key={row.ocadId} data-changed={row.changed || undefined} data-testid="print-link-color-row" data-ocad={row.ocadId}>
          <td className={numeric}>{row.ocadId}</td>
          <td><Swatch cmyk={row.beforeShown} label={`${text.before} ${fmt(row.beforeShown)}`} /></td>
          <td><Swatch cmyk={row.after} label={`${text.after} ${fmt(row.after)}`} /></td>
          <th scope="row">{row.name}{row.changed && <span className={styles.changed}> {text.changed}</span>}
            {row.hidden && <span className={styles.muted}> {text.hidden}</span>}</th>
          {CHANNELS.map(channel => <td key={channel} className={numeric}>
            <PercentField value={row.cmyk[channel]} label={text.field(row.name, channel.toUpperCase())} testId={`print-link-${row.ocadId}-${channel}`}
              onChange={value => onColor(row, set(row.cmyk, channel, value), row.lighten)} /></td>)}
          <td className={numeric}><PercentField value={row.lighten} signed label={text.field(row.name, text.lighten)}
            onChange={value => onColor(row, row.cmyk, value)} /></td>
          {sides && <td><CourseSideSelect name={row.name} cell={sides.of(row)} onChange={side => sides.onChange(row, side)}
            testId={`print-colors-side-${row.ocadId}`} /></td>}
          {extra && <td>{extra.cell(row)}</td>}
          <td>{row.changed && <Button variant="quiet" onClick={() => onColor(row, null)}>{text.reset}</Button>}</td>
        </tr>)}
      </tbody>
    </Table>
    </fieldset>
    <div className={styles.tableFoot}>
      <p className={styles.muted}>{help ?? text.help}</p>
      {anyChanged && !readOnly && <Button onClick={onResetAll} data-testid="print-link-reset-all">{text.resetAll}</Button>}
    </div>
  </div>;
}
