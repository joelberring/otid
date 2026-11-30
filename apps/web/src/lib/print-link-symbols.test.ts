import { describe, expect, it } from "vitest";
import type { PrintLinkSymbol } from "@o-tid/contracts";
import { mmProblem, mmText, parseMm, shownSymbols, withSymbolChange } from "./print-link-symbols";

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
});
