import { describe, expect, it } from "vitest";
import {
  applyPrinterChanges, BUILT_IN_PRINT_PROFILES, fitPrintSymbolOverride, isSavedPrinterColors, mapColorAdjust, matchSavedPrinterColors, printerChangesAllowed,
  printerChangesOf, savedPrinterColors, validatePrintProfile, validatePrintSymbolOverrides, withPaper, type PrintableSymbol
} from "../src";

const office = BUILT_IN_PRINT_PROFILES.find(item => item.id === "office")!;
const marshPoint: Pick<PrintableSymbol, "code" | "name" | "dimensions"> = { code: "308.1", name: "Sankmark (minimimått)", dimensions: { kind: "POINT", scale: 100,
  editable: ["scale"], elements: [{ kind: "line", color: 16, lineWidth: 0.1, editable: ["lineWidth"] }, { kind: "area", color: 16, editable: [] }] } };
const narrowMarsh: Pick<PrintableSymbol, "code" | "name" | "dimensions"> = { code: "309.0", name: "Smal sankmark, surdrag", dimensions: { kind: "LINE",
  symbolSpacing: 0.45, editable: ["symbolSpacing"], elements: [{ kind: "dot", color: 14, diameter: 0.25, editable: ["diameter"] }] } };

describe("tryckläget steg 2b: profilens nya fält", () => {
  it("godtar streck, dubbellinje, avstånd, förstoring och element; avvisar fel mått", () => {
    const rows = [
      { code: "308.1", name: "Sankmark (minimimått)", scale: 120.5, elements: [{ index: 0, lineWidth: 0.08 }] },
      { code: "309.0", name: "Smal sankmark, surdrag", symbolSpacing: 0.5, elements: [{ index: 0, diameter: 0.3 }] },
      { code: "507.0", name: "Liten otydlig stig", dashLength: 3, dashGap: 0, dashSecondaryGap: 0.3 },
      { code: "502.2", name: "Bred väg", doubleWidth: 0.4, doubleLeftWidth: 0.1 }
    ];
    expect(validatePrintSymbolOverrides(rows)).toEqual(rows);
    for (const bad of [
      [{ code: "308.1", name: "x", scale: 10 }],
      [{ code: "308.1", name: "x", scale: 100.25 }],
      [{ code: "308.1", name: "x", elements: [{ index: 0 }] }],
      [{ code: "308.1", name: "x", elements: [{ index: 0, lineWidth: 0.1 }, { index: 0, diameter: 0.2 }] }],
      [{ code: "308.1", name: "x", elements: [{ index: -1, lineWidth: 0.1 }] }],
      [{ code: "308.1", name: "x", elements: [{ index: 0, width: 0.1 }] }],
      [{ code: "507.0", name: "x", dashLength: 1, dashSecondaryGap: 1 }],
      [{ code: "507.0", name: "x", dashGap: -0.1 }],
      [{ code: "502.2", name: "x", doubleLeftWidth: 6 }]
    ]) expect(() => validatePrintSymbolOverrides(bad), JSON.stringify(bad)).toThrow();
  });

  it("papperet läggs på alla färger och banan, klippt till 0–100; banans linjebredd som faktor", () => {
    const profile = { ...office, paper: { c: 0, m: 0, y: -5, k: 2.5 }, courseLineScale: 1.2 };
    expect(validatePrintProfile(profile)).toBe(profile);
    expect(() => validatePrintProfile({ ...office, paper: { c: 0, m: 0, y: -31, k: 0 } })).toThrow();
    expect(() => validatePrintProfile({ ...office, paper: { c: 0, m: 0, y: 0.25, k: 0 } })).toThrow();
    expect(() => validatePrintProfile({ ...office, courseLineScale: 2.5 })).toThrow();
    const adjust = mapColorAdjust(profile, [{ id: 1, name: "Svart" }, { id: 7, name: "Grön 100%" }]);
    expect(adjust[1]).toEqual({ paper: { c: 0, m: 0, y: -0.05, k: 0.025 } });
    expect(adjust[7]).toEqual({ lighten: 0.3, paper: { c: 0, m: 0, y: -0.05, k: 0.025 } });
    expect(mapColorAdjust({ ...office, paper: { c: 0, m: 0, y: 0, k: 0 } }, [{ id: 1, name: "Svart" }])).toEqual({});
    expect(withPaper({ c: 20, m: 100, y: 3, k: 99 }, profile.paper)).toEqual({ c: 20, m: 100, y: 0, k: 100 });
    // Bara kanaler som redan trycks ändras: vitt förblir vitt och K100-svart får ingen cyan (en plåt, inte två).
    expect(withPaper({ c: 0, m: 0, y: 0, k: 0 }, { c: 3, m: 0, y: -5, k: 2 })).toEqual({ c: 0, m: 0, y: 0, k: 0 });
    expect(withPaper({ c: 0, m: 0, y: 0, k: 100 }, { c: 3, m: 0, y: -5, k: -2 })).toEqual({ c: 0, m: 0, y: 0, k: 98 });
    expect(withPaper({ c: 0, m: 0, y: 0, k: 100 }, { c: 3, m: 0, y: -5, k: 0 })).toEqual({ c: 0, m: 0, y: 0, k: 100 });
    expect(withPaper({ c: 76, m: 0, y: 91, k: 0 }, { c: 3, m: 4, y: -5, k: 2 })).toEqual({ c: 79, m: 0, y: 86, k: 0 });
    expect(withPaper({ c: 1, m: 0, y: 2, k: 0 }, { c: -5, m: 0, y: 30, k: 0 })).toEqual({ c: 0, m: 0, y: 32, k: 0 });
  });

  it("tryckaren får ändra papperet och banans linjebredd, inget annat; ändringarna går att läsa tillbaka och spara", () => {
    const changes = { course: null, colors: [], symbols: [], paper: { c: 0, m: 0, y: -4, k: 0 }, courseLineScale: 1.25 };
    const next = applyPrinterChanges(office, changes);
    expect(next).toMatchObject({ paper: changes.paper, courseLineScale: 1.25 });
    expect(printerChangesAllowed(office, next)).toBe(true);
    expect(printerChangesOf(office, next)).toEqual(changes);
    expect(printerChangesAllowed(office, { ...next, courseLineScale: 3 })).toBe(false);
    expect(printerChangesAllowed(office, { ...next, paper: { c: 0, m: 0, y: 40, k: 0 } })).toBe(false);
    const saved = savedPrinterColors(changes, []);
    expect(isSavedPrinterColors(saved)).toBe(true);
    expect(isSavedPrinterColors({ ...saved, paper: { c: 99, m: 0, y: 0, k: 0 } })).toBe(false);
    expect(matchSavedPrinterColors(saved, []).changes).toEqual(changes);
  });

  it("raden passas mot symbolen: mått och element som symbolen inte har tas bort, elementen matchas på plats", () => {
    expect(fitPrintSymbolOverride({ code: "308.1", name: "Sankmark (minimimått)", lineWidth: 0.2, scale: 110,
      elements: [{ index: 0, lineWidth: 0.08 }, { index: 1, lineWidth: 0.08 }, { index: 4, diameter: 1 }] }, marshPoint))
      .toEqual({ row: { code: "308.1", name: "Sankmark (minimimått)", scale: 110, elements: [{ index: 0, lineWidth: 0.08 }] }, dropped: ["lineWidth", "element 2", "element 5"] });
    expect(fitPrintSymbolOverride({ code: "309.0", name: "Smal sankmark, surdrag", dashLength: 2 }, narrowMarsh)).toEqual({ dropped: ["dashLength"] });
    const saved = { course: null, colors: [], symbols: [{ code: "308.1", name: "Sankmark (minimimått)", elements: [{ index: 0, lineWidth: 0.08 }, { index: 3, lineWidth: 0.08 }] },
      { code: "309", name: "Smal sankmark, surdrag", lineWidth: 0.3 }] };
    expect(matchSavedPrinterColors(saved, [], [marshPoint, narrowMarsh])).toMatchObject({ changes: { symbols: [{ code: "308.1", elements: [{ index: 0, lineWidth: 0.08 }] }] },
      skippedSymbols: ["309 Smal sankmark, surdrag"] });
  });
});
