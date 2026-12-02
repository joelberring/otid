"use client";

import type { Sheet } from "@o-tid/course-setting";
import { paperGuides } from "../../lib/course-setting-paper-guides";
import styles from "./course-setting-print-page.module.css";

const GUIDE = { fill: "none", stroke: "#8a8a8a", strokeWidth: 1, vectorEffect: "non-scaling-stroke", pointerEvents: "none" } as const;

/**
 * Ägaren 2026-12-02: i layoutläget papperets kant (heldragen), layoutens marginal (streckad) och skrivarens
 * icke-utskrivbara kant (prickad, `PRINTER_EDGE_MM`). 1 px oavsett zoom, går inte att välja och syns aldrig i utskriften
 * (`paperOutline` döljs i `@media print`; PDF:en ritas på servern utan dem).
 */
export function PaperGuidesLayer({ sheet }: { sheet: Sheet }) {
  const { edge, margin, printable } = paperGuides(sheet.paper);
  return <g className={styles.paperOutline} data-testid="paper-guides" aria-hidden="true">
    {/* En tiondels mm in, så att linjen inte klipps till hälften av arkets kant. */}
    <rect x={edge.x + 0.1} y={edge.y + 0.1} width={edge.width - 0.2} height={edge.height - 0.2} {...GUIDE} data-testid="paper-guide-edge" />
    {margin && <rect {...margin} {...GUIDE} strokeDasharray="5 3" data-testid="paper-guide-margin" />}
    <rect {...printable} {...GUIDE} strokeDasharray="1 3" data-testid="paper-guide-printable" />
  </g>;
}
