import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readMapFile } from "@o-tid/map-file";
import { describe, expect, it } from "vitest";
import {
  BUILT_IN_PRINT_PROFILES, printableSymbols, printSymbolOverridesAllowed, validatePrintProfile, validatePrintSymbolOverrides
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
