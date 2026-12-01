import { describe, expect, it } from "vitest";
import type { PrintLinkSymbol } from "@o-tid/contracts";
import { BUILT_IN_PRINT_PROFILES } from "@o-tid/course-setting";
import { measureProblem, measureValue, mmProblem, mmText, paperScale, parseMm, parsePercent, shownSymbols, symbolEditable, withMeasure, withSymbolChange } from "./print-link-symbols";
import { parsePaper, withCourseLineChange, withNumberOutlineChange, withPaperChange } from "./print-link-colors";
import { printLinkSv } from "../i18n/print-link-sv";

const marsh: PrintLinkSymbol = { code: "308.0", name: "Sankmark", kind: "AREA", colors: [{ id: 2, name: "Blå" }], count: 3,
  dimensions: { kind: "AREA", hatchWidth: 0.1, hatchSpacing: 0.3, hatchAngles: [0], editable: ["hatchWidth", "hatchSpacing"] } };
const stone: PrintLinkSymbol = { code: "206.0", name: "Sten", kind: "POINT", colors: [], count: 1, dimensions: { kind: "POINT", editable: [] } };
const none = { course: null, colors: [], symbols: [] };

describe("ADR-0231: tryckarens symbolmått", () => {
  it("läser mm med komma eller punkt och högst tre decimaler", () => {
    expect(parseMm("0,08")).toBe(0.08);
    expect(parseMm("0.333")).toBe(0.333);
    expect(parseMm("0,0801")).toBeUndefined();
    expect(parseMm("abc")).toBeUndefined();
    expect(mmText(0.33)).toBe("0,33");
    expect(mmText(0.33, "en")).toBe("0.33");
  });

  it("prövar gränserna och rastrets avstånd mot linjebredden", () => {
    expect(mmProblem(marsh, undefined, "hatchWidth", 0.08)).toBeUndefined();
    expect(mmProblem(marsh, undefined, "hatchWidth", 0.3)).toEqual({ kind: "SPACING", width: 0.3 });
    expect(mmProblem(marsh, undefined, "hatchSpacing", 25)).toEqual({ kind: "RANGE", min: 0.01, max: 20 });
    expect(mmProblem(marsh, undefined, "hatchWidth", 6)).toEqual({ kind: "RANGE", min: 0.01, max: 5 });
  });

  it("sparar bara ändrade mått och tar bort raden när allt är som i kartan", () => {
    const one = withSymbolChange(none, marsh, "hatchWidth", 0.08);
    expect(one.symbols).toEqual([{ code: "308.0", name: "Sankmark", hatchWidth: 0.08 }]);
    const two = withSymbolChange(one, marsh, "hatchSpacing", 0.33);
    expect(two.symbols).toEqual([{ code: "308.0", name: "Sankmark", hatchWidth: 0.08, hatchSpacing: 0.33 }]);
    expect(withSymbolChange(withSymbolChange(two, marsh, "hatchWidth", 0.1), marsh, "hatchSpacing", null).symbols).toEqual([]);
    expect(shownSymbols([marsh, stone], two, "CHANGED", "")).toEqual([marsh]);
    expect(shownSymbols([marsh, stone], none, "EDITABLE", "")).toEqual([marsh]);
    expect(shownSymbols([marsh, stone], none, "USED", "20")).toEqual([stone]);
    expect(shownSymbols([marsh, stone], none, "USED", "sank")).toEqual([marsh]);
  });

  it("på papperet: bara när utskrifterna har en gemensam skala som skiljer sig från kartans", () => {
    expect(paperScale(15000, [10000])).toEqual({ map: 15000, print: 10000, factor: 1.5 });
    expect(paperScale(15000, [10000, 10000])).toEqual({ map: 15000, print: 10000, factor: 1.5 });
    expect(paperScale(15000, [15000])).toBeUndefined();
    expect(paperScale(15000, [10000, 7500])).toBeUndefined();
    expect(paperScale(null, [10000])).toBeUndefined();
    expect(paperScale(15000, [null])).toBeUndefined();
    expect(printLinkSv.symbols.onPaper(10000, mmText(0.08 * 1.5))).toBe("på papperet i 1:10\u00a0000: 0,12 mm");
    expect(printLinkSv.symbols.scaleHelp(15000, 10000, 1.5)).toBe("Kartan är i 1:15\u00a0000 och skrivs ut i 1:10\u00a0000. "
      + "Måtten anges i kartans skala, som i OCAD, och förstoras 1,5 gånger i utskriften.");
  });
});

describe("steg 2b: element, förstoring, streck och procent", () => {
  const point: PrintLinkSymbol = { code: "308.1", name: "Sankmark (minimimått)", kind: "POINT", colors: [{ id: 16, name: "Blå" }], count: 70,
    dimensions: { kind: "POINT", scale: 100, editable: ["scale"], elements: [{ kind: "line", color: 16, lineWidth: 0.1, editable: ["lineWidth"] },
      { kind: "line", color: 16, lineWidth: 0.1, editable: ["lineWidth"] }] } };
  const path: PrintLinkSymbol = { code: "507.0", name: "Liten otydlig stig", kind: "LINE", colors: [], count: 1, dimensions: { kind: "LINE", lineWidth: 0.18,
    dashLength: 2.25, dashGap: 0.8, dashEndLength: 2.25, dashSecondaryGap: 0.25, editable: ["lineWidth", "dashLength", "dashGap", "dashEndLength", "dashSecondaryGap"] } };
  const none = { course: null, colors: [], symbols: [] };

  it("elementens mått sparas per element och tas bort när de är som i kartan (med förstoringen)", () => {
    const one = withMeasure(none, point, { element: 1, field: "lineWidth" }, 0.08);
    expect(one.symbols).toEqual([{ code: "308.1", name: "Sankmark (minimimått)", elements: [{ index: 1, lineWidth: 0.08 }] }]);
    const both = withMeasure(one, point, { element: 0, field: "lineWidth" }, 0.08);
    expect(both.symbols?.[0]?.elements).toEqual([{ index: 0, lineWidth: 0.08 }, { index: 1, lineWidth: 0.08 }]);
    const larger = withMeasure(none, point, { field: "scale" }, 150);
    expect(measureValue(point, larger.symbols?.[0], { element: 0, field: "lineWidth" })).toBeCloseTo(0.15);
    expect(withMeasure(larger, point, { element: 0, field: "lineWidth" }, 0.15).symbols).toEqual([{ code: "308.1", name: "Sankmark (minimimått)", scale: 150 }]);
    expect(withMeasure(larger, point, { field: "scale" }, 100).symbols).toEqual([]);
    expect(symbolEditable(point)).toBe(true);
  });

  it("prövar procent, gruppens mellanrum och mellanrum 0", () => {
    expect(parsePercent("120,5")).toBe(120.5);
    expect(parsePercent("120,55")).toBeUndefined();
    expect(measureProblem(point, undefined, { field: "scale" }, 500)).toEqual({ kind: "RANGE", min: 25, max: 400 });
    expect(measureProblem(path, undefined, { field: "dashSecondaryGap" }, 3)).toEqual({ kind: "GROUP", length: 2.25 });
    expect(measureProblem(path, undefined, { field: "dashGap" }, 0)).toBeUndefined();
    expect(measureProblem(point, undefined, { element: 0, field: "lineWidth" }, 6)).toEqual({ kind: "RANGE", min: 0.01, max: 5 });
  });

  it("papperet: −30…30 med en decimal; lika med arrangörens tas bort", () => {
    expect(parsePaper("−4,5")).toBe(-4.5);
    expect(parsePaper("+3")).toBe(3);
    expect(parsePaper("31")).toBeUndefined();
    const base = BUILT_IN_PRINT_PROFILES.find(profile => profile.id === "office")!;
    expect(withPaperChange(none, base, { c: 0, m: 0, y: -4, k: 0 })).toEqual({ ...none, paper: { c: 0, m: 0, y: -4, k: 0 } });
    expect(withPaperChange({ ...none, paper: { c: 0, m: 0, y: -4, k: 0 } }, base, { c: 0, m: 0, y: 0, k: 0 })).toEqual(none);
    expect(withCourseLineChange(none, undefined, 1.2)).toEqual({ ...none, courseLineScale: 1.2 });
    expect(withCourseLineChange({ ...none, courseLineScale: 1.2 }, undefined, 1)).toEqual(none);
    // Numrens vita kant (2026-12-01): lika med arrangörens tas bort, och den följer med när linjebredden ändras.
    expect(withNumberOutlineChange(none, undefined, 0.2)).toEqual({ ...none, numberOutlineMm: 0.2 });
    expect(withNumberOutlineChange({ ...none, numberOutlineMm: 0.2 }, 0.2, 0.2)).toEqual(none);
    expect(withNumberOutlineChange({ ...none, numberOutlineMm: 0.3 }, 0.2, null)).toEqual(none);
    expect(withCourseLineChange({ ...none, numberOutlineMm: 0.3 }, undefined, 1.2)).toEqual({ ...none, numberOutlineMm: 0.3, courseLineScale: 1.2 });
  });
});
