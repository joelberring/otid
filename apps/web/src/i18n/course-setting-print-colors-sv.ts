import { plural } from "./plural";

/**
 * "Färger för tryck" på utskriftssidan (ADR-0215, tillägg 2026-11-30): statusraden, «Fyll i från», tabellen som tryckarens
 * (ADR-0231), färgordningen och före/efter.
 */
export const printColorsSv = {
  heading: "Färger för tryck",
  /** Statusraden: varifrån färgerna kommer och hur många som är ändrade för hand. */
  sourceName: { FILE: "Kartans egna färger", BL_FOREST: "BL skog", BL_SPRINT: "BL sprint" } as Record<"FILE" | "BL_FOREST" | "BL_SPRINT", string>,
  status: (source: string, hand: number) => `Färger: ${source}${hand > 0 ? ` · ${hand} ändrade för hand` : ""}`,
  stalePdfs: (count: number) => `${plural(count, "PDF gjordes", "PDF:er gjordes")} med äldre färger – skapa ${count === 1 ? "den" : "dem"} igen.`,
  printerFollows: "Tryckarens länk följer färgerna här; rader tryckaren själv ändrat gäller före.",
  missing: (count: number) => `${plural(count, "färg saknar", "färger saknar")} BL-rad och trycks med filens värde.`,
  fillMissing: "Fyll i dem från BL",
  fillFrom: "Fyll i från:",
  fillHelp: "Fyller i tabellen direkt. BL: färger med säker matchning får BL:s värde, övriga behåller filens. Kartfilen ändras aldrig.",
  fillFile: "Kartfilen",
  fillBlForest: "BL skog",
  fillBlSprint: "BL sprint",
  fitsMap: "passar kartan",
  savedGroup: "Sparade i tävlingen",
  other: (name: string) => `Egen: ${name}`,
  confirmFill: (source: string, hand: number) => `Fylla i från ${source}? ${plural(hand, "ändring", "ändringar")} för hand försvinner.`,
  blColumn: "BL-rad",
  blNone: "ingen – filens värde",
  blProposed: "förslaget",
  blLabel: (name: string) => `BL-rad för ${name}`,
  tableHelp: "Före är kartfilens färg, Efter det som trycks. Ändra CMYK eller Ljusare % direkt; ”ändrad” betyder ändrad för hand, och ”Återställ” ger tillbaka det ”Fyll i från” gav.",
  orderHeading: "Färgordning",
  normOrder: "Lägg banan i normens färgordning",
  norm: "Norm",
  norms: { ISOM: "Skog (ISOM)", ISSPROM: "Sprint (ISSprOM)" } as Record<"ISOM" | "ISSPROM", string>,
  normAuto: (detected: string) => `Ur kartan: ${detected}`,
  numbersOnTop: "Kontrollnummer och texter överst",
  passagesOnTop: "Passager överst",
  sidesHelp: "Kolumnen Banan i tabellen säger för varje kartfärg om den ligger över eller under banan; «(förval)» är normens ordning. Välj Under för en färg som täcker banan, t.ex. vägfyllning. Tryckaren kan ändra valet i sin länk.",
  numberOutline: "Vit kant runt kontrollnumren",
  numberOutlineWidth: "Kantens bredd (mm)",
  orderHelp: {
    ISOM: "Skog (ISOM 2017-2): ringar, linjer, start och mål under svart, brunt 100 % och blått 100 % för linjer och punkter, över asfalt, stora byggnaders fyllning och alla rastrerade färger. Kontrollnummer, texter och markeringar ligger överst. Kartans färger över banan trycks med övertryck; inom var sida behåller de kartfilens ordning.",
    ISSPROM: "Sprint (ISSprOM 2019-2): ringar, linjer, start och mål under svart 100 % och grönt för punkter, över blått, brunt och allt annat. Nummer och markeringar ligger alltid överst. Kartans färger över banan trycks med övertryck."
  } as Record<"ISOM" | "ISSPROM", string>,
  orderHelpIsomNumbersLow: "Skog (ISOM 2017-2): ringar, linjer, nummer, start och mål under svart, brunt 100 % och blått 100 % för linjer och punkter, över asfalt, stora byggnaders fyllning och alla rastrerade färger. Kurvorna korsar numren, så att de ser lite genomsiktliga ut. Kartans färger över banan trycks med övertryck; inom var sida behåller de kartfilens ordning.",
  orderTop: "Banan ligger överst, som i Purple Pen.",
  compare: "Hela kartan före och efter",
  compareHelp: "Dra reglaget: till vänster kartfilens färger med banan överst, till höger färgerna som trycks med banan i den ordning som gäller.",
  compareSlider: "Före och efter",
  compareDivider: "Gränsen mellan före och efter",
  compareWaiting: "Ritar kartbiten …",
  showBefore: "Före",
  showAfter: "Efter",
  noColors: "Kartfilens färger visas när kartan är inläst.",
  severity: { INFO: "Info:", WARNING: "Varning:", BLOCKING: "Blockerar:" } as Record<string, string>,
  more: "Mer",
  export: "Ladda ned (JSON)",
  import: "Läs in (JSON)",
  saving: "Sparar …",
  saved: "Sparat i tävlingens färgprofil.",
  saveFailed: "Färgerna sparades inte. Ladda om sidan och försök igen."
} as const;
