"use client";

import { useEffect, useState } from "react";
import type { PrintLinkSymbol } from "@o-tid/contracts";
import type { Cmyk100, PrinterChanges } from "@o-tid/course-setting";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import { cssOfCmyk } from "../../lib/course-setting-bl-proposal";
import {
  measureChanged, measureOriginal, measureProblem, measureValue, mmText, parseMm, parsePercent, rowOf, shownSymbols, symbolEditable, SYMBOL_GROUPS, withMeasure,
  withoutSymbol, type Measure, type MmProblem, type SymbolField, type SymbolFilter
} from "../../lib/print-link-symbols";
import type { paperScale } from "../../lib/print-link-symbols";

type Scale = ReturnType<typeof paperScale>;
import { useLanguage, useTexts } from "../language-provider";
import { Button, SearchField, Select } from "../ui";
import styles from "./print-link-symbols.module.css";

/** Ett mått: text som skrivs (komma eller punkt), fel i klartext, «i kartan: …», «på papperet …» och «Återställ». */
function MeasureField({ symbol, measure, label, changes, scale, onChange }: { symbol: PrintLinkSymbol; measure: Measure; label: string; changes: PrinterChanges;
  scale: Scale; onChange: (next: PrinterChanges) => void }) {
  const text = useTexts(printLinkSv.symbols, printLinkEn.symbols);
  const language = useLanguage();
  const percent = measure.element === undefined && measure.field === "scale";
  const row = rowOf(changes, symbol);
  const value = measureValue(symbol, row, measure);
  const original = percent ? 100 : measureOriginal(symbol, measure);
  const parse = percent ? parsePercent : parseMm;
  const [shown, setShown] = useState(value === undefined ? "" : mmText(value, language));
  const [problem, setProblem] = useState<MmProblem>();
  useEffect(() => { if (parse(shown) !== value) { setShown(value === undefined ? "" : mmText(value, language)); setProblem(undefined); } }, [value]);
  const changed = measureChanged(row, measure);
  const input = (next: string) => {
    setShown(next);
    const parsed = parse(next);
    const found = measureProblem(symbol, row, measure, parsed);
    setProblem(found);
    if (!found && parsed !== undefined) onChange(withMeasure(changes, symbol, measure, parsed));
  };
  const message = problem?.kind === "NUMBER" ? (percent ? text.errorPercent(25, 400) : text.errorNumber)
    : problem?.kind === "RANGE" ? (percent ? text.errorPercent(problem.min, problem.max) : text.errorRange(mmText(problem.min, language), mmText(problem.max, language)))
    : problem?.kind === "SPACING" ? text.errorSpacing(mmText(problem.width, language))
    : problem?.kind === "GROUP" ? text.errorGroup(mmText(problem.length, language)) : undefined;
  const key = measure.element === undefined ? measure.field : `element-${measure.element + 1}-${measure.field}`;
  const id = `print-link-mm-${key}`;
  return <div className={styles.field} data-changed={changed || undefined}>
    <label htmlFor={id}>{label}</label>
    <span className={styles.input}><input id={id} type="text" inputMode="decimal" value={shown} aria-invalid={message ? true : undefined}
      aria-describedby={`${id}-note`} onChange={event => input(event.target.value)} data-testid={`print-link-symbol-${key}`} />
      <span className={styles.unit}>{percent ? text.percent : text.mm}</span></span>
    <span id={`${id}-note`} className={styles.note}>{message ? <span className={styles.error} role="alert">{message}</span>
      : <>{original !== undefined && !percent ? text.inMap(mmText(measure.element === undefined ? original : measureOriginal(symbol, measure)!, language)) : null}
        {scale && value !== undefined && !percent && <span className={styles.paper} data-testid={`print-link-paper-${key}`}>{text.onPaper(scale.print,
          mmText(value * scale.factor, language))}</span>}</>}</span>
    <span className={styles.fieldReset}>{changed && <Button variant="quiet" onClick={() => onChange(withMeasure(changes, symbol, measure, null))}>{text.reset}</Button>}</span>
  </div>;
}

/** Elementen i en punktsymbol eller i symbolen längs linjen: «Element 1: linje, blå» med elementets mått. */
function Elements({ symbol, changes, scale, onChange }: { symbol: PrintLinkSymbol; changes: PrinterChanges; scale: Scale; onChange: (next: PrinterChanges) => void }) {
  const text = useTexts(printLinkSv.symbols, printLinkEn.symbols);
  const colorName = (id: number) => symbol.colors.find(color => color.id === id)?.name ?? "";
  return <>{(symbol.dimensions.elements ?? []).map((element, index) => <div key={index} className={styles.element} data-testid="print-link-element">
    <p className={styles.elementName}>{text.element(index + 1, text.elementKinds[element.kind], colorName(element.color))}</p>
    {element.editable.length === 0 ? <p className={styles.readOnly}>{text.elementArea}</p>
      : element.editable.map(field => <MeasureField key={field} symbol={symbol} measure={{ element: index, field }} label={text.elementFields[field]}
        changes={changes} scale={scale} onChange={onChange} />)}
  </div>)}</>;
}

/** Redigeringsrutan för vald symbol, med flikarna i OCAD:s symbolredigerare för typen som avsnitt. */
function SymbolEditor({ symbol, changes, scale, onChange }: { symbol: PrintLinkSymbol; changes: PrinterChanges; scale: Scale;
  onChange: (next: PrinterChanges) => void }) {
  const text = useTexts(printLinkSv.symbols, printLinkEn.symbols);
  const language = useLanguage();
  const dimensions = symbol.dimensions;
  const editable = new Set(dimensions.editable);
  const angles = dimensions.hatchAngles;
  const hasElements = (dimensions.elements ?? []).length > 0;
  const groups = SYMBOL_GROUPS.filter(group => group.fields.some(field => editable.has(field)) || (group.group === "along" && dimensions.elements && symbol.kind === "LINE")
    || (group.group === "point" && hasElements && symbol.kind === "POINT"));
  const field = (name: SymbolField) => <MeasureField key={name} symbol={symbol} measure={{ field: name }} label={text.fields[name]} changes={changes} scale={scale} onChange={onChange} />;
  return <section className={styles.editor} aria-labelledby="print-link-symbol-title" data-testid="print-link-symbol-editor">
    <h3 id="print-link-symbol-title"><span className={styles.code}>{symbol.code}</span> {symbol.name}</h3>
    <p className={styles.muted}>{text.kinds[symbol.kind]} · {text.count(symbol.count)}</p>
    {!symbolEditable(symbol) ? <p className={styles.why} data-testid="print-link-symbol-why">{text.whyNot[symbol.kind]}
      {dimensions.textSize !== undefined && <> {text.textSize(mmText(dimensions.textSize, language))}</>}</p>
      : <>{symbol.kind === "LINE" && !editable.has("lineWidth") && <p className={styles.readOnly}>{text.noMainLine}</p>}
      {groups.map(group => <fieldset key={group.group} className={styles.group} data-group={group.group}>
        <legend>{text.groups[group.group]}</legend>
        {group.fields.filter(name => editable.has(name)).map(field)}
        {group.group === "along" && <>
          {dimensions.symbolFollowsDash && <p className={styles.readOnly}>{text.followsDash}</p>}
          {dimensions.symbolEndLength !== undefined && dimensions.symbolEndLength > 0 && <p className={styles.readOnly}>{text.endLength(mmText(dimensions.symbolEndLength, language))}</p>}
          {dimensions.symbolCount !== undefined && <p className={styles.readOnly}>{text.perSpot(dimensions.symbolCount, mmText(dimensions.symbolGroupSpacing ?? 0, language))}</p>}
          <Elements symbol={symbol} changes={changes} scale={scale} onChange={onChange} />
        </>}
        {group.group === "point" && <><p className={styles.readOnly}>{text.scaleHelp2}</p>
          <Elements symbol={symbol} changes={changes} scale={scale} onChange={onChange} /></>}
        {group.group === "hatch" && angles && angles.length > 0 && <p className={styles.readOnly}>{text.angle}: {angles.map(angle => `${mmText(angle, language)}°`).join(", ")}</p>}
        {group.group === "structure" && dimensions.structureAngle !== undefined && <p className={styles.readOnly}>
          {text.angle}: {mmText(dimensions.structureAngle, language)}°{dimensions.structureShifted ? ` · ${text.shifted}` : ""}</p>}
      </fieldset>)}</>}
    {dimensions.decorations && dimensions.decorations.length > 0 && <p className={styles.readOnly}>
      {text.decorations(dimensions.decorations.map(name => text.decorationNames[name]).join(", ").replace(/, ([^,]*)$/, language === "sv" ? " och $1" : " and $1"))}</p>}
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
  const [chosen, setChosen] = useState<string>(() => symbols.find(symbolEditable)?.code ?? symbols[0]?.code ?? "");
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
    <p className={styles.muted}>{text.notEditableMore} {text.uncertain}</p>
  </div>;
}
