import type { CourseSettingEdit, Cmyk100, PrintProfile, SheetFrame } from "@o-tid/course-setting";
import { rgbFromCmyk } from "@o-tid/map-file";

/**
 * Färgerna för tryck på skärmen (skärmfärg via SWOP som kartan), sparandet av tävlingens profil och "hela kartan före och efter"
 * (ADR-0215, tillägg 2026-11-30: BL-förslagets radlista är ersatt av färgtabellen, `course-setting-color-table.ts`).
 */
const channel = (value: number) => Math.round(value * 255);
export const cssOfRgb = (rgb: { r: number; g: number; b: number }) => `rgb(${channel(rgb.r)}, ${channel(rgb.g)}, ${channel(rgb.b)})`;
/** CMYK i procent som skärmfärg, med samma SWOP-tabell som kartan ritas med. */
export const cssOfCmyk = (cmyk: Cmyk100) => cssOfRgb(rgbFromCmyk({ c: cmyk.c / 100, m: cmyk.m / 100, y: cmyk.y / 100, k: cmyk.k / 100 }));

/** Ändringarna som sparar tävlingens profil och väljer den för tävlingen. */
export const approvalEdits = (copy: PrintProfile): CourseSettingEdit[] =>
  [{ type: "PUT_PRINT_PROFILE", profile: copy }, { type: "SET_EVENT", changes: { printProfileId: copy.id } }];

/**
 * Kön för kartbilderna: en bild i taget i Workern (den ritar bara den senaste beställningen), de små kartbitarna före
 * arkens stora bilder.
 */
export class RenderQueue {
  private readonly waiting: { run: () => Promise<void>; priority: number }[] = [];
  private busy = false;

  add<T>(task: () => Promise<T>, priority = 0): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.waiting.push({ priority, run: () => task().then(resolve, reject) });
      this.waiting.sort((a, b) => b.priority - a.priority);
      void this.next();
    });
  }

  private async next(): Promise<void> {
    if (this.busy) return;
    const item = this.waiting.shift();
    if (!item) return;
    this.busy = true;
    try { await item.run(); } finally { this.busy = false; void this.next(); }
  }
}

/** Jämförelsens längsta sida i pixlar: rutan är högst 40rem bred, så 1 400 px räcker också på en skärm med dubbel täthet. */
export const COMPARE_MAX_PX = 1400;

/** Upplösningen för "hela kartan före och efter": högst 220 dpi och högst `COMPARE_MAX_PX` på längsta sidan (en stor karta ritas annars i minuter). */
export function compareDpi(clip: { readonly width: number; readonly height: number }): number {
  return Math.min(220, COMPARE_MAX_PX / Math.max(1, clip.width, clip.height) * 25.4);
}

type FrameLike = Pick<SheetFrame, "clip" | "transform" | "mapArea" | "figures"> & { readonly mirror?: boolean | undefined };

/**
 * Utsnittet för "hela kartan före och efter": banans figurer med marginal (kartans mm), inom ramens kartyta, som en ram
 * med samma transform (så att banpåtryckets noder i papperets mm hamnar rätt). Utan figurer hela ramen.
 */
export function compareFrame<T extends FrameLike>(frame: T, marginMm = 12): T {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (point: { x: number; y: number }, pad = 0) => {
    minX = Math.min(minX, point.x - pad); maxX = Math.max(maxX, point.x + pad); minY = Math.min(minY, point.y - pad); maxY = Math.max(maxY, point.y + pad);
  };
  for (const figure of frame.figures) {
    if (figure.kind === "circle") add(figure.center, figure.diameter / 2);
    else if (figure.kind === "polyline") figure.points.forEach(point => add(point));
    else if (figure.kind === "polygon") figure.rings.forEach(ring => ring.forEach(point => add(point)));
    else if (figure.kind === "text") add(figure.at);
    else if (figure.kind === "image") { add({ x: figure.rect.minX, y: figure.rect.minY }); add({ x: figure.rect.maxX, y: figure.rect.maxY }); }
    else if (figure.kind === "description") { add(figure.topLeft); add({ x: figure.topLeft.x + figure.layout.widthMm, y: figure.topLeft.y - figure.layout.heightMm }); }
  }
  if (!Number.isFinite(minX)) return frame;
  const area = { minX: Math.max(frame.mapArea.minX, minX - marginMm), minY: Math.max(frame.mapArea.minY, minY - marginMm),
    maxX: Math.min(frame.mapArea.maxX, maxX + marginMm), maxY: Math.min(frame.mapArea.maxY, maxY + marginMm) };
  if (area.maxX <= area.minX || area.maxY <= area.minY) return frame;
  const s = frame.transform.scale;
  const corner = { x: s * area.minX + frame.transform.translateX, y: -s * area.maxY + frame.transform.translateY };
  const axis = (frame.mapArea.minX + frame.mapArea.maxX) / 2;
  const mapArea = frame.mirror
    ? { minX: 2 * axis - area.maxX, maxX: 2 * axis - area.minX, minY: area.minY, maxY: area.maxY }
    : area;
  return { ...frame, mapArea, clip: { x: corner.x, y: corner.y, width: (area.maxX - area.minX) * s, height: (area.maxY - area.minY) * s } };
}
