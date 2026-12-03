"use client";

import { useMemo, useState } from "react";
import type { MapBundleResponse } from "@o-tid/contracts";
import { MAIN_LAYOUT, type CourseSettingEdit, type LayoutEntry } from "@o-tid/course-setting";
import { layoutEn } from "../../i18n/course-setting-layout-en";
import { layoutSv } from "../../i18n/course-setting-layout-sv";
import type { MatrixRow, RunnerLayoutRow } from "../../lib/course-setting-layouts";
import { useTexts } from "../language-provider";
import { Button } from "../ui";
import styles from "./course-setting-layout.module.css";

const MAX_HITS = 8;

/**
 * ADR-0217 tillägg 2026-12-03: löpare med egen layout (t.ex. en löpare som ska ha större skala). Sök bland tävlingens deltagare
 * (kartbuntarnas rader, samma källa som kartor per löpare), välj layout och lägg till. Bara löparens id sparas i banläggningen.
 */
export function LayoutRunners({ rows, bundleRows, entries, matrix, readOnly, save }: {
  rows: readonly RunnerLayoutRow[]; bundleRows: MapBundleResponse["rows"] | undefined; entries: readonly LayoutEntry[];
  matrix: readonly MatrixRow[]; readOnly: boolean; save: (edits: CourseSettingEdit[]) => Promise<boolean>;
}) {
  const text = useTexts(layoutSv, layoutEn).runners;
  const choices = entries.filter(entry => entry.id !== MAIN_LAYOUT);
  const [target, setTarget] = useState<string>("");
  const [query, setQuery] = useState("");
  const layout = choices.some(entry => entry.id === target) ? target : choices[0]?.id;
  const chosen = useMemo(() => new Set(rows.map(row => row.entryId)), [rows]);
  const hits = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("sv-SE");
    if (needle === "") return [];
    return (bundleRows ?? []).filter(row => row.entryId !== null && row.name !== null && !chosen.has(row.entryId)
      && [row.name, row.club ?? "", row.className].some(value => value.toLocaleLowerCase("sv-SE").includes(needle))).slice(0, MAX_HITS);
  }, [bundleRows, query, chosen]);
  const set = (entryId: string, value: string | null) => save([{ type: "SET_RUNNER_LAYOUTS", runners: { [entryId]: value } }]);
  const nameOf = (id: string) => entries.find(entry => entry.id === id)?.name ?? id;
  const statusOf = (row: RunnerLayoutRow) => matrix.find(item => item.name === row.courseName)?.cells.find(cell => cell.layout === row.layout)?.status;
  return <section className={styles.panel} aria-labelledby="layout-runners" data-testid="layout-runners">
    <h2 id="layout-runners">{text.heading}</h2>
    <p className={styles.muted}>{choices.length === 0 ? text.noLayouts : text.help}</p>
    {!readOnly && choices.length > 0 && <div className={styles.row}>
      <label className={styles.field}>{text.layout}
        <select value={layout} onChange={event => setTarget(event.target.value)} data-testid="layout-runners-target">
          {choices.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      <label className={styles.field}>{text.search}
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} data-testid="layout-runners-search" /></label>
    </div>}
    {hits.length > 0 && layout && <ul className={styles.list} data-testid="layout-runners-hits">{hits.map(row =>
      <li key={row.entryId} className={styles.row}>
        <span>{[row.name, row.club, row.className].filter(Boolean).join(", ")}</span>
        <Button variant="secondary" data-testid="layout-runners-add"
          onClick={() => void set(row.entryId!, layout).then(ok => { if (ok) setQuery(""); })}>{text.add(nameOf(layout))}</Button>
      </li>)}</ul>}
    {rows.length > 0 && <ul className={styles.list} data-testid="layout-runners-list">{rows.map(row => {
      const status = statusOf(row);
      return <li key={row.entryId} data-testid="layout-runner-row" data-layout={row.layout}>
        <div className={styles.row}>
          <strong>{row.name ?? text.unknown}</strong>
          <span className={styles.muted}>{[row.club, row.className].filter(Boolean).join(", ")}</span>
        </div>
        <div className={styles.row}>
          <span data-testid="layout-runner-count">{row.courseName ? text.count(row.courseName, row.variantCode ?? null, nameOf(row.layout)) : nameOf(row.layout)}</span>
          {(status === "OUTSIDE" || status === "PARTS") && <span className={styles.badge} data-status={status} data-testid="layout-runner-outside">{text.outside}</span>}
          {!readOnly && <Button variant="secondary" data-testid="layout-runner-remove" onClick={() => void set(row.entryId, null)}>{text.remove}</Button>}
        </div>
      </li>;
    })}</ul>}
  </section>;
}
