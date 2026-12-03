import { codeParts, type MapNorm } from "./map-norm";
import type { ImportLayer } from "./vector-import";

/**
 * Ägaren 2026-12-03 («kartorna kring Älvsjö, Långbro och Fruängen ska slås ihop … målet är ny kartnorm»): en annan
 * orienteringskartas symboler (lagren ur `map-file-source.ts`, «526.1 Byggnad (fyllning)») översatta till kartans egna i
 * ISSprOM 2019-2. Ren funktion utan I/O.
 *
 * Tre slags källor:
 * - **ISSOM** (den äldre sprintnormen med ISOM 2000:s nummer, svensk numrering som Östbergahöjden 2021 och
 *   Herrängen–Långbropark 2023): tabellen `FROM_ISSOM`, med form (punkt, linje, yta), eftersom samma nummer kan vara olika
 *   saker (112 är punkthöjd där men grop i ISSprOM).
 * - **ISSPROM** (samma norm, t.ex. Bandhagen–Hagsätra 2022 i OCAD:s uppsättning): samma nummer och form, annars OCAD:s
 *   undernummer efter namnet (501.100 «Step or edge of paved area» är kant, 501.1 och 501.2 är ytor; `FROM_ISSPROM`).
 * - **ISOM** (en skogskarta): samma nummer och form; ISSprOM 2019-2 har skogsnormens nummer för det mesta som finns i båda.
 *
 * Det som inte hör till kartbilden tas aldrig med: text, ramar och loggor (under 100, 8xx–9xx), nordlinjer och passmärken
 * (6xx), banpåtryck (7xx) och importerade hjälpsymboler (999). Konturlinjer som bara ritar kanten på en yta som får sin kant
 * på annat sätt (byggnadens kant läggs till av importen, `autoBuildingEdgeOf`) och taggar som egna objekt tas inte heller med.
 * Det som saknar motsvarighet lämnas utan förslag, så att kartritaren väljer.
 */
export type CrosswalkKind = "point" | "line" | "area";
export interface CrosswalkTarget { readonly id: string; readonly code: string; readonly kind: string; readonly name?: string | undefined }
/** Ett översatt lager: målsymbolens id, eller `null` när lagret aldrig ska med, eller `undefined` när det saknar förslag. */
export type CrosswalkResult = string | null | undefined;

/** «Höjden ur lasern» (ägaren 2026-12-03, kartritarens förslag: en gemensam kurvbild för hela området): kurvorna, stödkurvorna, hjälpkurvorna, lutningsstrecken och kurvsiffrorna. */
export const HEIGHT_TARGET_CODES: ReadonlySet<string> = new Set(["101", "101.1", "102", "102.1", "103"]);

/** Ett mål i O-Tids ISSprOM-mall per form; `-` = tas inte med. */
type Row = Partial<Record<CrosswalkKind, string>>;
const SKIP = "-";

/**
 * ISSOM 2007 med ISOM 2000:s nummer och de svenska varianterna (namnen ur Östbergahöjden 2021, Herrängen–Långbropark 2023
 * och Lida) → O-Tids ISSprOM 2019-2. Numret i källan som nyckel; undernummer som saknas faller tillbaka på huvudnumret.
 */
const FROM_ISSOM: Readonly<Record<string, Row>> = {
  "101": { line: "101" }, "102": { line: "102" }, "103": { line: "103" }, "104": { point: "101.1" }, "105": { point: SKIP, line: SKIP },
  "106": { line: "104" }, "107": { line: "105" }, "108": { line: "105.1" }, "109": { line: "107" }, "110": { line: "108" },
  "112": { point: "109" }, "113": { point: "110" }, "115": { point: "111" }, "116": { point: "112" }, "117": { area: "113" },
  "118": { point: "115" },
  "201": { line: "201" }, "202": { area: "206", point: "206" }, "203": { line: "202" }, "204": { point: "203" }, "205": { point: "203" },
  "206": { point: "204" }, "207": { point: "205" }, "208": { area: "208", point: "207" }, "209": { point: "207" }, "210": { area: "210" },
  "211": { area: "213" }, "212": { area: "214" },
  "301": { area: "301", line: "301.1" }, "302": { area: "301", point: "303" }, "303": { point: "303" }, "304": { area: "301", line: "301.1" },
  "305": { area: "302", line: "304" }, "306": { line: "305" }, "307": { line: "306" }, "308": { line: "309" }, "309": { area: "307" },
  "310": { area: "308" }, "311": { area: "310" }, "312": { point: "311" }, "313": { point: "312" }, "314": { point: "313" },
  "401": { area: "401" }, "402": { area: "402" }, "403": { area: "403" }, "404": { area: "404" }, "405": { area: "405" },
  "406": { area: "406" }, "407": { area: "407" }, "408": { area: "408" }, "409": { area: "409" }, "410": { area: "410" },
  "412": { area: "413" }, "413": { area: "413" }, "414": { line: "415" }, "415": { area: "412" }, "416": { line: "416" },
  "418": { point: "417" }, "419": { point: "418" }, "420": { point: "419" }, "421": { area: "411", line: "411.1" },
  "502": { line: "502" }, "503": { line: "503" }, "504": { line: "504" }, "505": { line: "504" }, "506": { line: "505" },
  "507": { line: "506" }, "508": { line: "507" }, "509": { line: "508" }, "512": { line: "512.1" }, "515": { line: "509.1" },
  "516": { line: "510" }, "517": { line: "511" }, "518": { line: "512.2" }, "519": { line: "513.1" }, "520": { line: "514" },
  "521": { line: "515" }, "522": { line: "516" }, "523": { line: "517" }, "524": { line: "518" }, "525": { point: "519" },
  "526": { area: "521", line: SKIP }, "527": { area: "520" }, "528": { area: "520" }, "529": { area: "501", line: "501.1" },
  "530": { line: "523", point: "523" }, "531": { line: "528" }, "532": { point: "531" }, "533": { line: "528" }, "534": { line: "529" },
  "535": { point: "524" }, "536": { point: "525" }, "537": { point: "526" }, "538": { point: "527" }, "539": { point: "530" },
  "540": { point: "531" }
};
/** Undernumren i ISSOM-kartorna som betyder något annat än huvudnumret. */
const FROM_ISSOM_SUB: Readonly<Record<string, Row>> = {
  "106.1": { line: "104" }, "106.2": { point: SKIP, line: SKIP }, "106.3": { line: "104" },
  "201.1": { line: "201" }, "201.2": { line: "201" }, "201.3": { point: SKIP, line: SKIP },
  "203.1": { line: "202" }, "203.2": { line: "202" }, "203.4": { line: "202" },
  "301.1": { line: "301.1" }, "301.2": { line: "301.1" }, "304.1": { area: "301" }, "304.2": { area: "301" }, "304.3": { line: "301.1" },
  "305.1": { area: "302" }, "305.2": { line: "302.1" }, "309.1": { line: SKIP },
  "506.1": { line: "505" }, "506.2": { line: "505" }, "506.3": { line: SKIP }, "506.4": { line: SKIP },
  "512.1": { line: "512.1" }, "515.1": { line: "509.1" }, "515.2": { line: "509.2" }, "518.1": { line: "512.2" },
  "519.1": { line: "513.1" }, "519.2": {}, "521.1": { line: "515" }, "521.3": {},
  "526.1": { area: "521" }, "526.2": { area: "522" }, "526.3": { point: "522.1" }, "526.4": { line: SKIP }, "526.5": { line: SKIP },
  "527.1": { area: "520" }, "528.1": { area: "520" },
  "529.1": { line: "501.1" }, "529.2": { line: "532" }, "529.3": { line: "532" }, "529.4": {}, "529.5": { area: "501" }, "529.6": { line: "501.1" },
  "529.7": {}, "529.8": {}
};
/**
 * OCAD:s ISSprOM 2019-2-uppsättning (Bandhagen–Hagsätra 2022) → O-Tids mall, för undernumren som skiljer. Ett namnmönster
 * avgör där OCAD har flera varianter under samma nummer.
 */
const FROM_ISSPROM_SUB: readonly { readonly code: RegExp; readonly kind: CrosswalkKind; readonly name?: RegExp; readonly to: string }[] = [
  { code: /^501\.\d+$/, kind: "line", name: /edge|kant|step|steg/i, to: "501.1" },
  { code: /^501\.2\d*$/, kind: "line", to: "501.2" },
  { code: /^501\.3\d*$/, kind: "area", to: "501.3" },
  { code: /^501\.\d+$/, kind: "area", to: "501" },
  { code: /^509\.1\d*$/, kind: "line", to: "509.1" }, { code: /^509\.2\d*$/, kind: "line", to: "509.2" },
  { code: /^512\.1\d*$/, kind: "line", to: "512.1" }, { code: /^512\.2\d*$/, kind: "line", to: "512.2" }, { code: /^512\.3\d*$/, kind: "area", to: "512.3" },
  { code: /^513\.2\d*$/, kind: "line", to: "513.2" }, { code: /^513\.\d+$/, kind: "line", to: "513.1" },
  { code: /^520\.\d+$/, kind: "area", to: "520" }, { code: /^521\.\d+$/, kind: "area", to: "521" }, { code: /^522\.\d+$/, kind: "area", to: "522" },
  { code: /^52[12]\.\d+$/, kind: "line", name: /outline|kontur|kant/i, to: SKIP },
  { code: /^522\.\d+$/, kind: "point", name: /pillar|pelare/i, to: "522.1" },
  { code: /^532\.\d+$/, kind: "line", to: "532" },
  { code: /^20[12]\.\d+$/, kind: "line", name: /^(?:cliff\s+|rock face\s+)?tags?$|^tagg/i, to: SKIP },
  { code: /^201\.\d+$/, kind: "line", to: "201" }, { code: /^202\.\d+$/, kind: "line", to: "202" },
  { code: /^203\.\d+$/, kind: "point", to: "203" },
  { code: /^10[13]\.1$/, kind: "point", to: "101.1" },
  { code: /^301\.\d+$/, kind: "line", to: "301.1" }, { code: /^302\.\d+$/, kind: "line", to: "302.1" }, { code: /^301\.\d+$/, kind: "area", to: "301" }, { code: /^302\.\d+$/, kind: "area", to: "302" },
  { code: /^406\.\d+$/, kind: "area", to: "406" }, { code: /^408\.\d+$/, kind: "area", to: "408" }, { code: /^410\.\d+$/, kind: "area", to: "410" },
  { code: /^416\.\d+$/, kind: "line", to: "416" }, { code: /^413\.\d+$/, kind: "area", to: "413" }, { code: /^210\.\d+$/, kind: "area", to: "210" }
];

/** Aldrig kartbild: logga och text under 100, nordlinjer och passmärken (6xx), banpåtryck (7xx), text och ramar (8xx–9xx), 999. */
function neverMapped(main: number): boolean {
  return main < 100 || main >= 600;
}

/** Lagrets nummer och namn ur «526.1 Byggnad (fyllning)»; undefined när namnet inte börjar med ett symbolnummer. */
export function layerCode(layer: string): { code: string; name: string } | undefined {
  const match = /^(\d{1,3}(?:\.\d{1,3})?)\s*(.*)$/.exec(layer.trim());
  return match ? { code: match[1]!, name: match[2]! } : undefined;
}
/** Lagrets främsta form (som importens förslag): punkter, annars ytor och slutna linjer, annars linjer. */
export function layerKind(layer: Pick<ImportLayer, "points" | "lines" | "closedLines" | "areas">): CrosswalkKind {
  if (layer.points >= layer.lines + layer.closedLines + layer.areas) return "point";
  return layer.areas > layer.lines + layer.closedLines ? "area" : "line";
}

/**
 * Målsymbolens nummer för ett lager i en kartfil (utan att leta i målets uppsättning): ett nummer, `-` (tas aldrig med) eller
 * undefined (inget förslag).
 */
export function crosswalkCode(source: { readonly code: string; readonly name: string; readonly kind: CrosswalkKind }, norm: MapNorm): string | undefined {
  const { main, sub } = codeParts(source.code);
  if (neverMapped(main) || source.kind !== "point" && source.kind !== "line" && source.kind !== "area") return SKIP;
  const exact = `${main}${sub ? `.${sub}` : ""}`;
  if (norm === "ISSOM") {
    const row = FROM_ISSOM_SUB[exact] ?? (sub ? FROM_ISSOM_SUB[`${main}.${String(sub).replace(/0+$/, "")}`] : undefined) ?? FROM_ISSOM[String(main)];
    return row?.[source.kind];
  }
  if (norm === "ISSPROM" && sub) {
    for (const rule of FROM_ISSPROM_SUB) {
      if (rule.kind !== source.kind || !rule.code.test(source.code) || rule.name && !rule.name.test(source.name)) continue;
      return rule.to;
    }
  }
  return exact;
}

/**
 * Målsymbolen i kartans uppsättning för ett lager i en kartfil: id, `null` (tas aldrig med) eller undefined (inget förslag).
 * Numret prövas exakt (också «521.0»), sedan huvudnumret med samma form när uppsättningen bara har en sådan.
 */
export function crosswalkSymbol(layer: ImportLayer, targets: readonly CrosswalkTarget[], norm: MapNorm,
  options: { readonly heightFromLaser?: boolean } = {}): CrosswalkResult {
  const parsed = layerCode(layer.name);
  if (!parsed) return undefined;
  const kind = layerKind(layer);
  const code = crosswalkCode({ ...parsed, kind }, norm);
  if (code === SKIP) return null;
  if (!code) return undefined;
  if (options.heightFromLaser && HEIGHT_TARGET_CODES.has(code)) return null;
  const sameKind = targets.filter(target => target.kind === kind);
  const exact = sameKind.find(target => target.code === code || target.code === `${code}.0`);
  if (exact) return exact.id;
  const { main } = codeParts(code);
  const family = sameKind.filter(target => codeParts(target.code).main === main);
  return family.length === 1 ? family[0]!.id : undefined;
}

/** Lager → symbol för hela kartfilen; lager som aldrig ska med eller saknar förslag finns inte i svaret. */
export function crosswalkMapping(layers: readonly ImportLayer[], targets: readonly CrosswalkTarget[], norm: MapNorm,
  options: { readonly heightFromLaser?: boolean } = {}): Map<string, string> {
  return new Map(layers.flatMap(layer => { const id = crosswalkSymbol(layer, targets, norm, options); return id ? [[layer.name, id] as const] : []; }));
}

/** Lagren som aldrig ska med (null) och de som saknar förslag (undefined), för att visa dem i importen. */
export function crosswalkGaps(layers: readonly ImportLayer[], targets: readonly CrosswalkTarget[], norm: MapNorm,
  options: { readonly heightFromLaser?: boolean } = {}): { readonly never: readonly string[]; readonly unknown: readonly string[] } {
  const never: string[] = [], unknown: string[] = [];
  for (const layer of layers) {
    const found = crosswalkSymbol(layer, targets, norm, options);
    if (found === null) never.push(layer.name); else if (found === undefined) unknown.push(layer.name);
  }
  return { never, unknown };
}
