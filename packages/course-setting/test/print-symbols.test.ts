import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readMapFile, symbolDimensions, withSymbolDimensions } from "@o-tid/map-file";
import { describe, expect, it } from "vitest";
import {
  BUILT_IN_PRINT_PROFILES, matchSavedPrinterColors, printableSymbols, printSymbolOverridesAllowed, savedPrinterColors, validatePrintProfile,
  validatePrintSymbolOverrides
} from "../src";

const read = (name: string) => readMapFile(new Uint8Array(readFileSync(join(import.meta.dirname, "../../../fixtures/maps", name))), name);

describe("symbolmått i utskriftsprofilen (tryckläget steg 2)", () => {
  it("godtar en giltig lista och profilen med den", () => {
    const symbols = [{ code: "308.0", name: "Sankmark", hatchWidth: 0.08, hatchSpacing: 0.33 }, { code: "101.0", name: "Höjdkurva", lineWidth: 0.18 }];
    expect(validatePrintSymbolOverrides(symbols)).toEqual(symbols);
    const profile = { ...BUILT_IN_PRINT_PROFILES[0]!, symbols };
    expect(validatePrintProfile(profile)).toBe(profile);
  });

  it.each([
    ["inte en lista", { code: "308.0" }],
    ["okänt fält", [{ code: "308.0", name: "Sankmark", hatchWidth: 0.1, angle: 45 }]],
    ["för smal", [{ code: "308.0", name: "Sankmark", hatchWidth: 0.001 }]],
    ["för bred", [{ code: "101.0", name: "Höjdkurva", lineWidth: 6 }]],
    ["inte ett tal", [{ code: "101.0", name: "Höjdkurva", lineWidth: "0.2" }]],
    ["för många decimaler", [{ code: "101.0", name: "Höjdkurva", lineWidth: 0.12345 }]],
    ["avstånd mindre än bredd", [{ code: "308.0", name: "Sankmark", hatchWidth: 0.3, hatchSpacing: 0.2 }]],
    ["inget mått", [{ code: "308.0", name: "Sankmark" }]],
    ["två gånger", [{ code: "308", name: "Sankmark", hatchWidth: 0.1 }, { code: "308.0", name: "Sankmark", hatchSpacing: 0.4 }]],
    ["utan namn", [{ code: "308.0", hatchWidth: 0.1 }]]
  ])("avvisar %s", (_label, value) => {
    expect(() => validatePrintSymbolOverrides(value)).toThrow(/symbolmåtten/);
    expect(() => validatePrintProfile({ ...BUILT_IN_PRINT_PROFILES[0]!, symbols: value })).toThrow(/symbolmåtten/);
  });

  it("tryckarens ändring: måtten fritt inom gränserna, namnet får inte bytas", () => {
    const base = [{ code: "308.0", name: "Sankmark", hatchWidth: 0.1 }];
    expect(printSymbolOverridesAllowed(base, [{ code: "308.0", name: "Sankmark", hatchWidth: 0.08, hatchSpacing: 0.33 }]))
      .toEqual({ ok: true, symbols: [{ code: "308.0", name: "Sankmark", hatchWidth: 0.08, hatchSpacing: 0.33 }] });
    expect(printSymbolOverridesAllowed(base, undefined)).toEqual({ ok: true, symbols: [] });
    expect(printSymbolOverridesAllowed(undefined, [{ code: "101", name: "Höjdkurva", lineWidth: 0.2 }]).ok).toBe(true);
    expect(printSymbolOverridesAllowed(base, [{ code: "308", name: "Annat", hatchWidth: 0.1 }]).ok).toBe(false);
    expect(printSymbolOverridesAllowed(base, [{ code: "308.0", name: "Sankmark", hatchWidth: 9 }]).ok).toBe(false);
  });

  it("en profil sparad på OCAD-kartan och öppnad på samma karta som Mapper-fil ger samma ritade mått; det som saknas redovisas", () => {
    const ocd = read("kartfil.ocd"), omap = read("kartfil.omap");
    const symbols = [
      { code: "308.0", name: "Sankmark", hatchWidth: 0.08, hatchSpacing: 0.33 },
      { code: "101.0", name: "Höjdkurva", lineWidth: 0.18 },
      { code: "206.0", name: "Sten", scale: 150, elements: [{ index: 0, diameter: 0.5 }] },
      { code: "505.0", name: "Stig", lineWidth: 0.3, dashLength: 3, dashGap: 0.5 },
      { code: "310.0", name: "Diffus sankmark", structureHeight: 0.33 }
    ];
    const saved = savedPrinterColors({ course: null, colors: [], symbols }, []);
    const opened = matchSavedPrinterColors(saved, [], printableSymbols(omap));
    expect(opened.skippedSymbols).toEqual(["310.0 Diffus sankmark"]);
    // Raderna får Mapper-filens nummer och namn.
    const inOmap = printableSymbols(omap);
    expect(opened.changes.symbols!.map(row => [row.code, row.name])).toEqual(["Sankmark", "Höjdkurva", "Sten", "Stig"]
      .map(name => { const symbol = inOmap.find(item => item.name === name)!; return [symbol.code, symbol.name]; }));
    const onOcd = withSymbolDimensions(ocd, symbols.slice(0, 4)), onOmap = withSymbolDimensions(omap, opened.changes.symbols);
    expect(onOcd.report).toEqual({ unknown: [], renamed: [], ignored: [] });
    expect(onOmap.report).toEqual({ unknown: [], renamed: [], ignored: [] });
    for (const name of ["Sankmark", "Höjdkurva", "Sten", "Stig"]) {
      const of = (map: typeof ocd) => { const symbol = [...map.symbols.values()].find(item => item.name === name)!; return symbolDimensions(map.symbols, symbol); };
      const a = of(onOcd.map), b = of(onOmap.map);
      for (const field of ["lineWidth", "hatchWidth", "hatchSpacing", "dashLength", "dashGap"] as const) expect(b[field], `${name} ${field}`).toBe(a[field]);
      expect(b.elements?.map(item => item.diameter), name).toEqual(a.elements?.map(item => item.diameter));
    }
  });

  for (const name of ["kartfil.ocd", "kartfil.omap"]) {
    it(`${name}: kartans symboler med mått, färger och antal, i nummerordning`, () => {
      const list = printableSymbols(read(name));
      expect(list.map(item => item.code.replace(/\.0$/, ""))).toEqual(["101", "206", "301", "308", "401", "406", "505", "999"]);
      const marsh = list.find(item => item.name === "Sankmark")!;
      expect(marsh).toMatchObject({ kind: "AREA", count: 1, dimensions: { hatchWidth: 0.1, hatchSpacing: 0.3, hatchAngles: [0], editable: ["hatchWidth", "hatchSpacing"] } });
      expect(marsh.colors).toHaveLength(1);
      expect(list.find(item => item.name === "Höjdkurva")).toMatchObject({ kind: "LINE", count: 2, dimensions: { lineWidth: 0.14, editable: ["lineWidth"] } });
      expect(list.find(item => item.name === "Sten")).toMatchObject({ kind: "POINT", dimensions: { editable: ["scale"], scale: 100, elements: [{ kind: "dot", editable: ["diameter"] }] } });
    });
  }
});
