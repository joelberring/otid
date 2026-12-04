/** ADR-0217 tillägg 2026-12-04: ärvd klippning följer terrängen i en layout med annan skala och annat papper. */
import { describe, expect, it } from "vitest";
import {
  applyEdit, inheritedClipLost, layoutDocument, layoutDocumentFollowingClip, paperClipRing, printSheetGroups, type CourseSettingDocument,
  type CourseSettingEdit, type PaperClip, type PrintLayout
} from "../src";
import { lineCourse } from "./build";

const A4 = { width: 827, height: 1169, margins: 28, landscape: false };
const A3_LANDSCAPE = { width: 1169, height: 1654, margins: 28, landscape: true };
const A7500: PrintLayout = { id: "a7500", name: "A-7500", scale: 7500, page: A3_LANDSCAPE };
const apply = (document: CourseSettingDocument, ...edits: CourseSettingEdit[]) => edits.reduce((doc, edit) => applyEdit(doc, edit).document, document);

function inside(point: { x: number; y: number }, polygon: readonly { x: number; y: number }[]): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!, b = polygon[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function setup(clip: PaperClip) {
  const { b, course, controls } = lineCourse(3);
  b.edit({ type: "UPDATE_COURSE", course, changes: { printScale: 10000 } });
  // Huvudlayouten: A4 stående 1:10 000 med automatiskt utsnitt (som ägarens bana A).
  const doc = apply(b.document, { type: "SET_PRINT_AREA", course, area: { automatic: true, restrictToPageSize: true, page: A4 } },
    { type: "ADD_LAYOUT", layout: A7500 }, { type: "SET_PAPER_LAYOUT", course, layout: { clip } });
  return { doc, course, controls };
}

const frameOf = (document: CourseSettingDocument, course: string, layout?: string) =>
  printSheetGroups(document, { kind: "COURSE" }, [{ course, ...(layout ? { layout } : {}) }])[0]!.sheets[0]!.frames[0]!;

describe("ärvd klippning i en annan layout (ADR-0217 tillägg 2026-12-04)", () => {
  it("polygonen i 1:10 000 A4 räknas om till 1:7 500 A3 liggande: samma polygon i kartans mm, kontrollerna innanför i båda", () => {
    // Polygonen runt banan i huvudarkets ram (A4 stående, banan mitt på arket).
    const main0 = frameOf(setup({ shape: "RECT", rect: { x: 0, y: 0, width: 1, height: 1 }, outside: "WHITE" }).doc, "1");
    const cx = main0.clip.width / 2, cy = main0.clip.height / 2;
    const clip: PaperClip = { shape: "POLYGON", points: [{ x: cx - 50, y: cy - 20 }, { x: cx + 60, y: cy - 25 }, { x: cx + 55, y: cy + 20 }, { x: cx - 45, y: cy + 25 }],
      outside: "WHITE" };
    const { doc, course, controls } = setup(clip);
    const main = frameOf(doc, course), other = frameOf(doc, course, "a7500");
    expect(other.printScale).toBe(7500);
    const projected = layoutDocumentFollowingClip(doc, "a7500");
    const moved = projected.event.paperLayouts?.[course]?.clip as PaperClip;
    expect(moved.shape).toBe("POLYGON");
    // Utan omräkning skulle papperspolygonen gälla oförändrad (felet 2026-12-04).
    expect(layoutDocument(doc, "a7500").event.paperLayouts?.[course]?.clip).toEqual(clip);
    const ringMain = paperClipRing(clip, main), ringOther = paperClipRing(moved, other);
    ringMain.forEach((point, index) => {
      expect(Math.abs(ringOther[index]!.x - point.x)).toBeLessThan(0.01);
      expect(Math.abs(ringOther[index]!.y - point.y)).toBeLessThan(0.01);
    });
    for (const control of controls) {
      const at = doc.controls[control]!.at;
      expect(inside(at, ringMain)).toBe(true);
      expect(inside(at, ringOther)).toBe(true);
    }
    // Utskriften (förhandsvisning och PDF) använder den omräknade klippningen: kartans pass har samma ring.
    const region = other.mapPasses?.[0]?.within.at(-1)?.[0];
    expect(region?.length).toBe(4);
    region!.forEach((point, index) => expect(Math.abs(point.x - ringMain[index]!.x)).toBeLessThan(0.01));
    expect(inheritedClipLost(doc, projected, course)).toBe(false);
  });

  it("en rektangel förblir en rektangel och följer terrängen", () => {
    const clip: PaperClip = { shape: "RECT", rect: { x: 20, y: 30, width: 100, height: 80 }, outside: "FADED" };
    const { doc, course } = setup(clip);
    const moved = layoutDocumentFollowingClip(doc, "a7500").event.paperLayouts?.[course]?.clip as PaperClip;
    expect(moved.shape).toBe("RECT");
    expect(moved.outside).toBe("FADED");
    const a = paperClipRing(clip, frameOf(doc, course)), b = paperClipRing(moved, frameOf(doc, course, "a7500"));
    a.forEach((point, index) => { expect(b[index]!.x).toBeCloseTo(point.x, 6); expect(b[index]!.y).toBeCloseTo(point.y, 6); });
  });

  it("samma skala och papper ger samma klippning; ett ark med eget papper behåller sin", () => {
    const clip: PaperClip = { shape: "POLYGON", points: [{ x: 10, y: 10 }, { x: 120, y: 10 }, { x: 60, y: 90 }], outside: "WHITE" };
    const { doc, course } = setup(clip);
    const same = apply(doc, { type: "ADD_LAYOUT", layout: { id: "lika", name: "Lika", scale: 10000, page: A4 } });
    // Exakt samma objekt som huvudlayoutens: inget räknas om.
    expect(layoutDocumentFollowingClip(same, "lika").event.paperLayouts?.[course]?.clip).toBe(same.event.paperLayouts?.[course]?.clip);
    expect(layoutDocumentFollowingClip(same, "lika")).toEqual(layoutDocument(same, "lika"));
    const own: PaperClip = { ...clip, points: [{ x: 15, y: 15 }, ...clip.points.slice(1)] };
    const withOwn = apply(doc, { type: "SET_PAPER_LAYOUT", course, printLayout: "a7500", layout: { clip: own } });
    expect(layoutDocumentFollowingClip(withOwn, "a7500").event.paperLayouts?.[course]?.clip).toEqual(own);
  });
});
