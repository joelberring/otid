"use client";

import { useEffect, useState } from "react";
import { COURSE_LINE_SCALE_LIMITS, type Cmyk100 } from "@o-tid/course-setting";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import { cssOfCmyk } from "../../lib/course-setting-bl-proposal";
import { mmText, parseMm, parsePercent } from "../../lib/print-link-symbols";
import { useLanguage, useTexts } from "../language-provider";
import { NumberOutlineField } from "../course-setting/course-setting-number-outline";
import { Button } from "../ui";
import styles from "./print-link-page.module.css";

/** Ett ringutsnitt med en sträcka, tre gånger förstorat (mm på papperet × 3), för att se linjebredden före och efter. */
const ENLARGE = 3;
function Sample({ lineMm, ringMm, color, label }: { lineMm: number; ringMm: number; color: string; label: string }) {
  const language = useLanguage();
  const ring = ringMm;
  return <figure>
    <svg width={`${(ring + 12) * ENLARGE}mm`} height={`${(ring + 2) * ENLARGE}mm`} viewBox={`0 0 ${ring + 12} ${ring + 2}`} role="img" aria-label={label}>
      <circle cx={1 + ring / 2} cy={1 + ring / 2} r={(ring - lineMm) / 2} fill="none" stroke={color} strokeWidth={lineMm} />
      <line x1={1 + ring + 0.35} y1={1 + ring / 2} x2={ring + 12} y2={1 + ring / 2} stroke={color} strokeWidth={lineMm} />
    </svg>
    <figcaption>{label} · {mmText(lineMm, language)} mm</figcaption>
  </figure>;
}

/**
 * Tryckläget steg 2b: «Banan» överst i symbolfliken. Linjebredden för banans linjer och ringar på papperet (mm, utgår från
 * banläggningens mått i utskriftens skala), sparad som faktor (`courseLineScale`). Bara ritningen: ringarnas storlek, siffrorna
 * och utläggningen ändras inte. Utan känt mått (olika skalor) skrivs procent av banläggningens.
 */
export function PrinterCourse({ baseMm, mixed, scale, changed, color, onChange, outline }: { baseMm: number | null; mixed: boolean; scale: number; changed: boolean;
  color: Cmyk100; onChange: (scale: number | null) => void;
  /** Den vita kanten runt kontrollnumren (mm på papperet, 0 = ingen); `onChange(null)` = arrangörens. */
  outline?: { readonly value: number; readonly changed: boolean; readonly onChange: (value: number | null) => void } | undefined }) {
  const text = useTexts(printLinkSv.course, printLinkEn.course);
  const language = useLanguage();
  const inMm = baseMm !== null;
  const shownOf = (factor: number) => inMm ? mmText(baseMm * factor, language) : String(Math.round(factor * 1000) / 10).replace(".", language === "sv" ? "," : ".");
  const [shown, setShown] = useState(shownOf(scale));
  const [problem, setProblem] = useState(false);
  useEffect(() => { setShown(shownOf(scale)); setProblem(false); }, [scale, baseMm]);
  const min = COURSE_LINE_SCALE_LIMITS.min, max = COURSE_LINE_SCALE_LIMITS.max;
  const input = (next: string) => {
    setShown(next);
    const value = inMm ? parseMm(next) : parsePercent(next);
    const factor = value === undefined ? undefined : Math.round((inMm ? value / baseMm : value / 100) * 1000) / 1000;
    const ok = factor !== undefined && factor >= min - 1e-9 && factor <= max + 1e-9;
    setProblem(!ok);
    if (ok) onChange(Math.min(max, Math.max(min, factor)));
  };
  const css = cssOfCmyk(color);
  return <section className={styles.courseBox} aria-labelledby="print-link-course" data-changed={changed || undefined} data-testid="print-link-course">
    <h2 id="print-link-course">{text.heading}</h2>
    <p className={styles.muted}>{text.help}</p>
    <div className={styles.courseRow}>
      <label htmlFor="print-link-course-line">{inMm ? text.lineWidth : text.percentLabel}</label>
      <span><input id="print-link-course-line" className={styles.percent} type="text" inputMode="decimal" value={shown} aria-invalid={problem || undefined}
        aria-describedby="print-link-course-note" onChange={event => input(event.target.value)} data-testid="print-link-course-line" />
        {" "}<span className={styles.muted}>{inMm ? text.onPaper : "%"}</span></span>
      <span id="print-link-course-note" className={styles.muted}>{problem
        ? <span role="alert" className={styles.error}>{inMm ? text.error(mmText(baseMm * min, language), mmText(baseMm * max, language)) : text.errorPercent(min * 100, max * 100)}</span>
        : <>{inMm && text.inSetting(mmText(baseMm, language))}{inMm && scale !== 1 && ` · ${text.percent(scale * 100)}`}</>}</span>
      {changed && <Button variant="quiet" onClick={() => onChange(null)}>{text.reset}</Button>}
    </div>
    {mixed && <p className={styles.muted}>{text.mixed}</p>}
    {outline && <div className={styles.courseRow} data-changed={outline.changed || undefined}>
      <NumberOutlineField value={outline.value} disabled={false} label={text.numberOutline} widthLabel={text.numberOutlineWidth}
        onChange={outline.onChange} testId="print-link-number-outline" />
      {outline.changed && <Button variant="quiet" onClick={() => outline.onChange(null)}>{text.reset}</Button>}
    </div>}
    {inMm && <div className={styles.courseSamples} role="group" aria-label={text.sample}>
      <Sample lineMm={baseMm} ringMm={baseMm / 0.35 * 5} color={css} label={text.before} />
      <Sample lineMm={baseMm * scale} ringMm={baseMm / 0.35 * 5} color={css} label={text.after} />
      <p className={styles.muted}>{text.sample}</p>
    </div>}
  </section>;
}
