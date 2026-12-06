"use client";

import type { MapBundleResponse } from "@o-tid/contracts";
import { directEntriesSv } from "../../i18n/direct-entries-sv";
import { directEntriesEn } from "../../i18n/direct-entries-en";
import { useTexts } from "../language-provider";
import { formatClockTime } from "../../lib/clock-time";
import styles from "./map-bundles.module.css";

/**
 * Ägaren 2026-12-06: "en lista med vilka som är direktanmälda så att sekretariatet kan skriva in namn på rätt karta i sista
 * stund". De direktanmälda per bana och variant (kartan att skriva namnet på), och kartor kvar per bana och variant. Utskriften
 * är bara listan (A4).
 */
const compare = (left: string, right: string) => left.localeCompare(right, "sv-SE", { numeric: true });

export function DirectEntries({ data, race, onPrint, onRefresh }: { data: MapBundleResponse; race: string; onPrint: () => void;
  onRefresh: () => void }) {
  const text = useTexts(directEntriesSv, directEntriesEn);
  const direct = data.directEntries;
  if (!direct) return null;
  const clock = (instant: string | null) => instant ? formatClockTime(instant, data.timeZone).slice(0, 5) : text.freeStart;
  const mapOf = (row: { courseName: string; variantCode: string | null }) => row.variantCode ? `${row.courseName} · ${row.variantCode}` : row.courseName;
  const entries = [...direct.entries].sort((left, right) => compare(left.courseName, right.courseName) ||
    compare(left.variantCode ?? "", right.variantCode ?? "") || left.registeredAt.localeCompare(right.registeredAt) || left.number - right.number);
  const stock = [...direct.stock.rows].sort((left, right) => compare(left.courseName, right.courseName) ||
    compare(left.variantCode ?? "", right.variantCode ?? ""));
  return <section className={styles.section} aria-labelledby="map-direct-title" data-testid="map-direct-entries">
    <h2 id="map-direct-title" className={styles.noPrint}>{text.title}</h2>
    <p className={`${styles.help} ${styles.noPrint}`}>{text.help}</p>
    {!direct.enabled && <p className={`${styles.muted} ${styles.noPrint}`}>{text.off}</p>}
    <div className={`${styles.tools} ${styles.noPrint}`}>
      <button className="primary" type="button" onClick={onPrint}>{text.print}</button>
      <button type="button" className="secondary" onClick={onRefresh}>{text.refresh}</button>
    </div>
    <header className={styles.printHeader}><h2>{text.title}</h2><p>{race}</p></header>
    <p role="status"><strong>{text.count(entries.length)}</strong></p>
    {entries.length === 0 ? <p>{text.empty}</p> : <div className={styles.tableScroll}>
      <table className={styles.table} aria-label={text.title}>
        <thead><tr><th scope="col">{text.map}</th><th scope="col" className={styles.num}>{text.number}</th><th scope="col">{text.name}</th>
          <th scope="col">{text.club}</th><th scope="col">{text.className}</th><th scope="col">{text.card}</th><th scope="col">{text.start}</th>
          <th scope="col">{text.registered}</th></tr></thead>
        <tbody>{entries.map(row => <tr key={row.entryId}>
          <td className={styles.code}>{mapOf(row)}</td><td className={styles.num}>{row.number}</td><td>{row.name}</td><td>{row.club ?? ""}</td>
          <td>{row.className}</td><td>{row.card ?? ""}</td><td>{clock(row.startTime)}</td><td>{clock(row.registeredAt)}</td>
        </tr>)}</tbody>
      </table></div>}
    <h3>{text.stockTitle}</h3>
    <p className={styles.help}>{text.source[direct.stock.source]}</p>
    <div className={styles.tableScroll}><table className={styles.table} aria-label={text.stockTitle} data-testid="map-direct-stock">
      <thead><tr><th scope="col">{text.course}</th><th scope="col">{text.variant}</th><th scope="col" className={styles.num}>{text.printed}</th>
        <th scope="col" className={styles.num}>{text.runners}</th><th scope="col" className={styles.num}>{text.left}</th></tr></thead>
      <tbody>{stock.map(row => <tr key={`${row.courseName}-${row.variantCode ?? ""}`}>
        <th scope="row">{row.courseName}</th><td className={styles.code}>{row.variantCode ?? "–"}</td><td className={styles.num}>{row.printed}</td>
        <td className={styles.num}>{row.runners}</td><td className={`${styles.num} ${styles.code}`}>{row.left}</td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}
