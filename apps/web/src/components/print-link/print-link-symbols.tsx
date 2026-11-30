"use client";

import { useEffect, useState } from "react";
import type { PrintLinkSymbol } from "@o-tid/contracts";
import type { Cmyk100, PrinterChanges } from "@o-tid/course-setting";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import { cssOfCmyk } from "../../lib/course-setting-bl-proposal";
import {
  currentValue, mmProblem, mmText, parseMm, rowOf, shownSymbols, SYMBOL_GROUPS, withoutSymbol, withSymbolChange, type MmProblem,
  type SymbolField, type SymbolFilter
} from "../../lib/print-link-symbols";
import type { paperScale } from "../../lib/print-link-symbols";

type Scale = ReturnType<typeof paperScale>;
import { useLanguage, useTexts } from "../language-provider";
import { Button, SearchField, Select } from "../ui";
import styles from "./print-link-symbols.module.css";

/** Ett mått i mm: text som skrivs (komma eller punkt), fel i klartext, «i kartan: …» och «Återställ». */
function MmField({ symbol, field, changes, scale, onChange }: { symbol: PrintLinkSymbol; field: SymbolField; changes: PrinterChanges; scale: Scale;
  onChange: (next: PrinterChanges) => void }) {
  const text = useTexts(printLinkSv.symbols, printLinkEn.symbols);
  const language = useLanguage();
  const row = rowOf(changes, symbol);
  const value = currentValue(symbol, row, field);
  const original = symbol.dimensions[field];
  const [shown, setShown] = useState(value === undefined ? "" : mmText(value, language));
  const [problem, setProblem] = useState<MmProblem>();
  useEffect(() => { if (parseMm(shown) !== value) { setShown(value === undefined ? "" : mmText(value, language)); setProblem(undefined); } }, [value]);
  const changed = (row as Record<string, unknown> | undefined)?.[field] !== undefined;
  const input = (next: string) => {
    setShown(next);
    const parsed = parseMm(next);
    const found = mmProblem(symbol, row, field, parsed);
    setProblem(found);
    if (!found && parsed !== undefined) onChange(withSymbolChange(changes, symbol, field, parsed));
  };
  const message = problem?.kind === "NUMBER" ? text.errorNumber : problem?.kind === "RANGE" ? text.errorRange(mmText(problem.min, language), mmText(problem.max, language))
    : problem?.kind === "SPACING" ? text.errorSpacing(mmText(problem.width, language)) : undefined;
  const id = `print-link-mm-${field}`;
  return <div className={styles.field} data-changed={changed || undefined}>
    <label htmlFor={id}>{text.fields[field]}</label>
    <span className={styles.input}><input id={id} type="text" inputMode="decimal" value={shown} aria-invalid={message ? true : undefined}
      aria-describedby={`${id}-note`} onChange={event => input(event.target.value)} data-testid={`print-link-symbol-${field}`} />
      <span className={styles.unit}>{text.mm}</span></span>
    <span id={`${id}-note`} className={styles.note}>{message ? <span className={styles.error} role="alert">{message}</span>
      : <>{original !== undefined ? text.inMap(mmText(original, language)) : null}
        {scale && value !== undefined && <span className={styles.paper} data-testid={`print-link-paper-${field}`}>{text.onPaper(scale.print,
          mmText(value * scale.factor, language))}</span>}</>}</span>
    <span>{changed && <Button variant="quiet" onClick={() => onChange(withSymbolChange(changes, symbol, field, null))}>{text.reset}</Button>}</span>
  </div>;
}

/** Redigeringsrutan för vald symbol, med fälten som OCAD:s symbolredigerare har för typen. */
function SymbolEditor({ symbol, changes, scale, onChange }: { symbol: PrintLinkSymbol; changes: PrinterChanges; scale: Scale;
  onChange: (next: PrinterChanges) => void }) {
  const text = useTexts(printLinkSv.symbols, printLinkEn.symbols);
  const language = useLanguage();
  const editable = new Set(symbol.dimensions.editable);
  const angles = symbol.dimensions.hatchAngles;
  return <section className={styles.editor} aria-labelledby="print-link-symbol-title" data-testid="print-link-symbol-editor">
    <h3 id="print-link-symbol-title"><span className={styles.code}>{symbol.code}</span> {symbol.name}</h3>
    <p className={styles.muted}>{text.kinds[symbol.kind]} · {text.count(symbol.count)}</p>
    {editable.size === 0 ? <p>{text.notEditable}</p> : SYMBOL_GROUPS.filter(group => group.fields.some(field => editable.has(field))).map(group =>
      <fieldset key={group.group} className={styles.group}>
        <legend>{text.groups[group.group]}</legend>
        {group.fields.filter(field => editable.has(field)).map(field => <MmField key={field} symbol={symbol} field={field} changes={changes} scale={scale} onChange={onChange} />)}
        {group.group === "hatch" && angles && angles.length > 0 && <p className={styles.readOnly}>{text.angle}: {angles.map(angle => `${mmText(angle, language)}°`).join(", ")}</p>}
        {group.group === "structure" && symbol.dimensions.structureAngle !== undefined && <p className={styles.readOnly}>
          {text.angle}: {mmText(symbol.dimensions.structureAngle, language)}°{symbol.dimensions.structureShifted ? ` · ${text.shifted}` : ""}</p>}
      </fieldset>)}
    <p className={styles.muted}>{text.notEditableMore}</p>
    {rowOf(changes, symbol) && <div><Button onClick={() => onChange(withoutSymbol(changes, symbol))}>{text.resetSymbol}</Button></div>}
  </section>;
}

/**
 * ADR-0231: fliken «2 Symboler» – till vänster kartans symboler sorterade på nummer som i OCAD:s symbolfönster (sök och filter,
 * förval «Används i kartan»), till höger redigeringsrutan för vald symbol. Ändrade symboler är markerade.
 */
export function PrinterSymbols({ symbols, changes, scale, colorOf, onChange }: { symbols: readonly PrintLinkSymbol[]; changes: PrinterChanges;
  /** Kartans och utskriftens skala när de skiljer sig (måtten «på papperet»). */
  scale: Scale; colorOf: (id: number) => Cmyk100 | undefined; onChange: (next: PrinterChanges) => void }) {
  const text = useTexts(printLinkSv.symbols, printLinkEn.symbols);
  const [filter, setFilter] = useState<SymbolFilter>("USED");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<string>(() => symbols.find(symbol => symbol.dimensions.editable.length > 0)?.code ?? symbols[0]?.code ?? "");
  const list = shownSymbols(symbols, changes, filter, search);
  const symbol = symbols.find(item => item.code === chosen);
  if (symbols.length === 0) return <p className={styles.muted}>{text.noMap}</p>;
  return <div className={styles.symbols}>
    <p className={styles.help}>{text.help}</p>
    {scale && <p className={styles.help} data-testid="print-link-scale-help">{text.scaleHelp(scale.map, scale.print, scale.factor)}</p>}
    <div className={styles.layout}>
      <section className={styles.listArea} aria-label={text.heading}>
        <div className={styles.tools}>
          <SearchField label={text.search} value={search} onChange={event => setSearch(event.target.value)} placeholder={text.search} />
          <Select label={text.filter} value={filter} onChange={event => setFilter(event.target.value as SymbolFilter)}>
            <option value="USED">{text.filterUsed}</option><option value="EDITABLE">{text.filterEditable}</option>
            <option value="CHANGED">{text.filterChanged}</option></Select>
        </div>
        {list.length === 0 ? <p className={styles.muted}>{text.none}</p> : <ul className={styles.list} data-testid="print-link-symbol-list">
          {list.map(item => {
            const color = item.colors[0] ? colorOf(item.colors[0].id) : undefined;
            const changed = rowOf(changes, item) !== undefined;
            return <li key={item.code}><button type="button" className={styles.item} aria-pressed={item.code === chosen} data-changed={changed || undefined}
              data-testid="print-link-symbol" onClick={() => setChosen(item.code)}>
              <span className={styles.code}>{item.code}</span>
              <span className={styles.swatch} style={color ? { background: cssOfCmyk(color) } : undefined} aria-hidden="true" data-kind={item.kind} />
              <span className={styles.name}>{item.name}{changed && <span className={styles.changed}> {text.changed}</span>}</span>
              <span className={styles.kind}>{text.kinds[item.kind]}</span>
            </button></li>;
          })}
        </ul>}
      </section>
      {symbol ? <SymbolEditor key={symbol.code} symbol={symbol} changes={changes} scale={scale} onChange={onChange} /> : <p className={styles.muted}>{text.choose}</p>}
    </div>
    <p className={styles.muted}>{text.uncertain}</p>
  </div>;
}
