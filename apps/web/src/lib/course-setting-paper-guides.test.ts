import { describe, expect, it } from "vitest";
import { outsidePrintable, paperGuides, PRINTER_EDGE_MM } from "./course-setting-paper-guides";

const a4 = { widthMm: 210, heightMm: 297, marginMm: 7 };

describe("hjälplinjerna på arket (ägaren 2026-12-02)", () => {
  it("ger papperets kant, marginalen och skrivarens 5 mm-kant", () => {
    expect(PRINTER_EDGE_MM).toBe(5);
    const guides = paperGuides(a4);
    expect(guides.edge).toEqual({ x: 0, y: 0, width: 210, height: 297 });
    expect(guides.margin).toEqual({ x: 7, y: 7, width: 196, height: 283 });
    expect(guides.printable).toEqual({ x: 5, y: 5, width: 200, height: 287 });
  });

  it("utan marginal finns ingen streckad linje", () => {
    expect(paperGuides({ ...a4, marginMm: 0 }).margin).toBeUndefined();
  });

  it("varnar bara för det som går utanför den utskrivbara ytan", () => {
    expect(outsidePrintable({ x: 5, y: 5, width: 200, height: 287 }, a4)).toBe(false);
    expect(outsidePrintable({ x: 4, y: 20, width: 10, height: 10 }, a4)).toBe(true);
    expect(outsidePrintable({ x: 20, y: 20, width: 10, height: 274 }, a4)).toBe(true);
    expect(outsidePrintable({ x: 196, y: 20, width: 10, height: 10 }, a4)).toBe(true);
  });
});
