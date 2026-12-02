import type { PaperRect } from "@o-tid/course-setting";

/**
 * Skrivarens icke-utskrivbara kant i mm på varje sida (ägaren 2026-12-02: «ta ett standardmått»). 5 mm är vanligt för
 * laser- och kontorsskrivare; många klarar 3–4 mm, men 5 mm är säkert. Bara en hjälplinje på skärmen, inget som sparas.
 */
export const PRINTER_EDGE_MM = 5;

/** Hjälplinjerna i layoutläget (papperets mm): papperets kant, layoutens marginal och skrivarens utskrivbara yta. */
export interface PaperGuides {
  readonly edge: PaperRect;
  /** Saknas när marginalen är 0 (den sammanfaller med kanten). */
  readonly margin: PaperRect | undefined;
  readonly printable: PaperRect;
}

const inset = (widthMm: number, heightMm: number, mm: number): PaperRect =>
  ({ x: mm, y: mm, width: Math.max(0, widthMm - 2 * mm), height: Math.max(0, heightMm - 2 * mm) });

export function paperGuides(paper: { readonly widthMm: number; readonly heightMm: number; readonly marginMm: number }): PaperGuides {
  const margin = Math.max(0, paper.marginMm);
  return {
    edge: { x: 0, y: 0, width: paper.widthMm, height: paper.heightMm },
    margin: margin > 0 ? inset(paper.widthMm, paper.heightMm, margin) : undefined,
    printable: inset(paper.widthMm, paper.heightMm, PRINTER_EDGE_MM)
  };
}

/** Ligger rutan (helt eller delvis) utanför skrivarens utskrivbara yta? En hundradels mm räknas som innanför. */
export function outsidePrintable(rect: PaperRect, paper: { readonly widthMm: number; readonly heightMm: number }): boolean {
  const tolerance = 0.01;
  return rect.x < PRINTER_EDGE_MM - tolerance || rect.y < PRINTER_EDGE_MM - tolerance
    || rect.x + rect.width > paper.widthMm - PRINTER_EDGE_MM + tolerance || rect.y + rect.height > paper.heightMm - PRINTER_EDGE_MM + tolerance;
}
