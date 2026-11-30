import type { PrintSymbolOverride } from "@o-tid/course-setting";
import { withSymbolDimensions, type ParsedMap } from "@o-tid/map-file";

/**
 * Tryckläget steg 2: kartan med utskriftsprofilens symbolmått (`withSymbolDimensions`), per nyckel (måtten som JSON). Den nya
 * kartan får ett eget rumsligt index (indexet hör till kartobjektet), så bara de senaste (`size`, t.ex. före och efter)
 * sparas. Används bara för att rita; ringklipp, hinder och förslag räknas på kartfilens karta.
 */
export class PrintedMapCache {
  private readonly maps = new Map<string, ParsedMap>();
  private source: ParsedMap | undefined;

  constructor(private readonly size = 2) {}

  get(source: ParsedMap, symbols: readonly PrintSymbolOverride[] | undefined): ParsedMap {
    if (!symbols || symbols.length === 0) return source;
    if (source !== this.source) { this.maps.clear(); this.source = source; }
    const key = JSON.stringify(symbols);
    const printed = this.maps.get(key) ?? withSymbolDimensions(source, symbols).map;
    this.maps.delete(key);
    this.maps.set(key, printed);
    for (const old of this.maps.keys()) if (this.maps.size > this.size) this.maps.delete(old);
    return printed;
  }
}
