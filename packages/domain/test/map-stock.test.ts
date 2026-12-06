import { describe, expect, it } from "vitest";
import { mapsLeft, mapStock, variantWithMapLeft } from "../src/map-stock";

describe("kartor kvar för direktanmälan (ägaren 2026-12-06)", () => {
  it("räknar tryckta minus löpare per bana och variant, layouter ihop, aldrig under noll", () => {
    const stock = mapStock([
      { courseName: "A", variantCode: "AC", printCount: 5 }, { courseName: "A", variantCode: "AC", printCount: 2, layout: "Stor skala" },
      { courseName: "A", variantCode: "AD", printCount: 3 }, { courseName: "B", variantCode: null, printCount: 4 }
    ], [
      { courseName: "A", variantCode: "AC", runnerCount: 6 }, { courseName: "A", variantCode: "AD", runnerCount: 4 },
      { courseName: "B", variantCode: null, runnerCount: 1 }, { courseName: "C", variantCode: null, runnerCount: 2 }
    ]);
    expect(stock).toEqual([
      { courseName: "A", variantCode: "AC", printed: 7, runners: 6, left: 1 },
      { courseName: "A", variantCode: "AD", printed: 3, runners: 4, left: 0 },
      { courseName: "B", variantCode: null, printed: 4, runners: 1, left: 3 },
      { courseName: "C", variantCode: null, printed: 0, runners: 2, left: 0 }
    ]);
    expect(mapsLeft(stock, "A", "AC")).toBe(1);
    expect(mapsLeft(stock, "B", null)).toBe(3);
    expect(mapsLeft(stock, "D", null)).toBe(0);
  });

  it("väljer den första varianten i efteranmälans ordning som har en karta kvar", () => {
    const left = new Map([["AC", 0], ["AD", 2], ["BC", 1], ["BD", 0]]);
    const codes = ["AC", "AD", "BC", "BD"];
    expect(variantWithMapLeft(["AC", "BC", "AD"], codes, code => left.get(code) ?? 0)).toBe("BC");
    // Ingen i ordningen har en kvar: den första av banans varianter som har en.
    expect(variantWithMapLeft(["AC", "BD"], codes, code => left.get(code) ?? 0)).toBe("AD");
    expect(variantWithMapLeft(["AC"], codes, () => 0)).toBeUndefined();
  });
});
