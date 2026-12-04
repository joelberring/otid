/**
 * ADR-0217 tillägg 2026-12-04: ärvd klippning följer terrängen. Klippningen (`PaperClip`) står i ramens mm på papperet; ett ark
 * i en annan layout (annan skala eller annat papper) som ärver huvudlayoutens papper får klippningen omräknad via kartans mm:
 * huvudarkets ram (papper → karta) och sedan arkets egen ram (karta → papper). Ramarna räknas som utskriften gör (layoutens
 * "Kartor per ark", annars en sida per bana). Går en ram inte att räkna ut ärvs ingen klippning ("NONE"). Texter, bilder och
 * övriga element ärvs som förut i papperets mm.
 */
import { countCourseParts } from "./course-parts";
import { layoutCoursePage } from "./page-layout";
import type { PaperRect } from "./paper-anchor";
import { effectivePaper, type CoursePaperLayout, type PaperClip } from "./paper-items";
import { findPrintLayout, layoutDocument, MAIN_LAYOUT, sheetLayoutOfLayout } from "./print-layouts";
import { sheetLayoutSheets, type SheetLayout } from "./sheet-layout";
import type { CourseSettingDocument, MapRect } from "./types";

type Transform = { readonly scale: number; readonly translateX: number; readonly translateY: number };
/** En kartram på arket: ramen i papperets mm och transformen kartans mm → papperets mm. */
export interface ClipFrame { readonly clip: PaperRect; readonly transform: Transform }

/** Klippningen från en ram till en annan via kartans mm (samma terräng). Samma ram ger samma klippning (samma objekt). */
export function clipBetweenFrames(clip: PaperClip, from: ClipFrame, to: ClipFrame): PaperClip {
  const same = from.clip.x === to.clip.x && from.clip.y === to.clip.y && from.transform.scale === to.transform.scale
    && from.transform.translateX === to.transform.translateX && from.transform.translateY === to.transform.translateY;
  if (same) return clip;
  const f = from.transform, t = to.transform;
  const move = (p: { readonly x: number; readonly y: number }) => {
    const x = (from.clip.x + p.x - f.translateX) / f.scale, y = -(from.clip.y + p.y - f.translateY) / f.scale;
    return { x: t.scale * x + t.translateX - to.clip.x, y: -t.scale * y + t.translateY - to.clip.y };
  };
  if (clip.shape === "POLYGON") return { ...clip, points: clip.points.map(move) };
  // Transformerna har bara skala och förskjutning: rektangeln förblir axelparallell.
  const a = move(clip.rect), b = move({ x: clip.rect.x + clip.rect.width, y: clip.rect.y + clip.rect.height });
  return { ...clip, rect: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) } };
}

/** Banans (delens) första kartram som utskriften lägger ut den i en layout, eller undefined. */
export function courseClipFrame(document: CourseSettingDocument, template: SheetLayout | undefined, course: string, part: number | undefined,
  mapBounds: MapRect | undefined): ClipFrame | undefined {
  try {
    const item = { course, ...(part !== undefined ? { part } : {}) };
    if (template) {
      const frame = sheetLayoutSheets(document, template, [item], { mapBounds })[0]?.frames.find(row => row.course === course);
      return frame ? { clip: frame.clip, transform: frame.transform } : undefined;
    }
    const page = layoutCoursePage(document, { ...item, mapBounds, descriptions: false })[0];
    return page ? { clip: page.clip, transform: page.transform } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `layoutDocument` med ärvd klippning omräknad till layoutens ramar: för varje bana (och kartbytenas delar) vars klippning i
 * layouten är huvudlayoutens (arkets eget papper saknas och layouten har ingen mall), räknad via kartans mm. Huvudlayouten,
 * en layout med mall och ett ark med eget papper ger samma som `layoutDocument`.
 */
export function layoutDocumentFollowingClip(document: CourseSettingDocument, layout: string | undefined,
  options: { readonly mapBounds?: MapRect | undefined } = {}): CourseSettingDocument {
  const projected = layoutDocument(document, layout);
  if (layout === undefined || layout === MAIN_LAYOUT || projected === document) return projected;
  const found = findPrintLayout(document, layout);
  if (!found || found.paperTemplate) return projected;
  const mainTemplate = sheetLayoutOfLayout(document, MAIN_LAYOUT), ownTemplate = sheetLayoutOfLayout(document, layout);
  const papers: Record<string, CoursePaperLayout> = { ...(projected.event.paperLayouts ?? {}) };
  let changed = false;
  for (const course of ["ALL_CONTROLS", ...document.courses.map(item => item.id)]) {
    let count = 1;
    if (course !== "ALL_CONTROLS") { try { count = countCourseParts(document, course); } catch { count = 1; } }
    const parts = count > 1 ? Array.from({ length: count }, (_, part) => part) : [undefined];
    for (const part of parts) {
      const clip = effectivePaper(document, course, part).clip;
      // Bara ärvd klippning: samma objekt som huvudlayoutens (banans, delens eller mallens).
      if (!clip || effectivePaper(projected, course, part).clip !== clip) continue;
      const from = courseClipFrame(document, mainTemplate, course, part, options.mapBounds);
      const to = from ? courseClipFrame(projected, ownTemplate, course, part, options.mapBounds) : undefined;
      const moved = from && to ? clipBetweenFrames(clip, from, to) : "NONE" as const;
      if (moved === clip) continue;
      const key = part === undefined ? course : `${course}#${part}`;
      papers[key] = { ...(papers[key] ?? {}), clip: moved };
      changed = true;
    }
  }
  return changed ? { ...projected, event: { ...projected.event, paperLayouts: papers } } : projected;
}

/** Om arket i layouten skulle ärva huvudlayoutens klippning men ingen ram gick att räkna ut (klippningen följer inte med). */
export function inheritedClipLost(document: CourseSettingDocument, projected: CourseSettingDocument, course: string): boolean {
  return effectivePaper(document, course).clip !== undefined && projected.event.paperLayouts?.[course]?.clip === "NONE";
}
