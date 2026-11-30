import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readMapFile, type AreaSymbol } from "@o-tid/map-file";
import { PrintedMapCache } from "./printed-map-cache";

const read = () => readMapFile(new Uint8Array(readFileSync(join(import.meta.dirname, "../../../../fixtures/maps/kartfil.omap"))), "kartfil.omap");
const marsh = (hatchWidth: number) => [{ code: "308.0", name: "Sankmark", hatchWidth }];

describe("PrintedMapCache (tryckläget steg 2)", () => {
  it("utan symbolmått är det kartfilens karta; med mått en egen karta per nyckel, de två senaste sparas", () => {
    const map = read();
    const cache = new PrintedMapCache();
    expect(cache.get(map, undefined)).toBe(map);
    expect(cache.get(map, [])).toBe(map);
    const thin = cache.get(map, marsh(0.08));
    expect(thin).not.toBe(map);
    expect(thin.objects).toBe(map.objects);
    expect(([...thin.symbols.values()].find(symbol => symbol.name === "Sankmark") as AreaSymbol).hatches[0]!.width).toBe(0.08);
    expect(cache.get(map, marsh(0.08))).toBe(thin);
    const wide = cache.get(map, marsh(0.12));
    expect(cache.get(map, marsh(0.08))).toBe(thin);
    cache.get(map, marsh(0.2));
    expect(cache.get(map, marsh(0.12))).not.toBe(wide);
    // En ny kartfil tömmer sparade kartor.
    const other = read();
    expect(cache.get(other, marsh(0.08)).objects).toBe(other.objects);
  });
});
