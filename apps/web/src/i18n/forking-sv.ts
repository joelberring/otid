/** Steg 49: gafflingar som bild och struktur (enkel gaffling, fjäril) i arbetsytan och resultatlistorna. */
import type { ForkingProblem } from "@o-tid/domain";
import { plural } from "./plural";

type LegPoint = "START" | "FINISH" | number;
const point = (value: LegPoint) => value === "START" ? "Start" : value === "FINISH" ? "Mål" : String(value);
const km = (meters: number) => `${(meters / 1000).toLocaleString("sv-SE", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} km`;

export const forkingSv = {
  start: "Start",
  finish: "Mål",
  courseDiagram: (course: string) => `Banbild för ${course}: start till mål med gafflingarna`,
  runnerDiagram: (name: string, code: string) => `Banbild: ${name} sprang variant ${code}`,
  legButton: (from: string, to: string) => `Sträckan ${from}–${to}`,
  controlButton: (code: number, center: boolean) => center ? `Fjärilens mittkontroll ${code}` : `Kontroll ${code}`,
  branchButton: (letter: string, loop: boolean) => loop ? `Slinga ${letter}` : `Alternativ ${letter}`,
  branchCountShort: (entries: number, readOut: number) => `${entries}/${readOut}`,
  branchCountLong: (entries: number, readOut: number) =>
    `${plural(entries, "anmäld", "anmälda")}, ${plural(readOut, "avläst", "avlästa")}`,
  // Användartestet 2026-11-12: siffrorna i bilden ("A · 8/3") förklarade per alternativ och under bilden.
  branchCount: (letter: string, loop: boolean, counts: string) => loop ? `Fjärilen ${letter}: ${counts}` : `Alternativ ${letter}: ${counts}`,
  countsCaption: "Siffrorna efter bokstaven: anmälda/avlästa på alternativet.",
  // Banlistan
  variantsBelow: (count: number) => count === 1 ? "1 variant (se nedan)" : `${count} varianter (se nedan)`,
  title: "Gafflingar",
  editForking: "Redigera gafflingar",
  editForkingLabel: (course: string) => `Redigera gafflingar på ${course}`,
  makeForked: "Gaffla banan",
  makeForkedLabel: (course: string) => `Gaffla banan ${course}`,
  convert: "Gör om till struktur",
  convertLabel: (course: string) => `Gör om ${course} till struktur`,
  convertHelp: (added: number) => added === 0 ? "Varianterna går att beskriva som gafflingar. Då kan du redigera dem i bilden."
    : `Varianterna går att beskriva som gafflingar. Strukturen ger ${plural(added, "variant", "varianter")} till.`,
  derivedHelp: "Bilden är räknad ur banfilens varianter. Redigera varianterna var för sig.",
  mode: "Gafflingssätt",
  modes: { BALANCED: "Utjämnad", UNEQUAL: "Fulgaffling" },
  modeHelp: {
    BALANCED: "Fjärilar och utjämnade gafflingar: alla varianter ska ha samma sträckor. Du får en varning annars.",
    UNEQUAL: "Alternativen behöver inte vara likvärdiga, bara nästan. Skillnaden visas som en upplysning."
  },
  modeSaved: (mode: "BALANCED" | "UNEQUAL") => mode === "BALANCED" ? "Banan är utjämnad." : "Banan är en fulgaffling.",
  warning: (legs: readonly { from: LegPoint; to: LegPoint; variantCodes: readonly string[] }[]) =>
    `Varianterna har inte samma sträckor: ${legs.slice(0, 6).map(leg =>
      `${point(leg.from)}–${point(leg.to)} (${[...new Set(leg.variantCodes)].join(", ")})`).join("; ")}${legs.length > 6 ? " …" : ""}`,
  notice: "Fulgaffling: alternativen är inte utjämnade. Det stoppar inget.",
  lengths: (shortest: number, longest: number) => shortest === longest ? `Alla varianter ${km(shortest)}`
    : `${km(shortest)}–${km(longest)}, skillnad ${Math.round(longest - shortest)} m`,
  length: (meters: number | null) => meters === null ? "–" : km(meters),
  difference: (meters: number | null) => meters === null || meters === 0 ? "" : `+${meters} m`,
  lengthColumn: "Längd",
  // Redigeringen
  editorTitle: (course: string) => `Gafflingar på ${course}`,
  editorHelp: "Tryck på en kontroll eller en sträcka i bilden för att lägga till en fjäril eller en gaffling. Skriv kontrollerna i varje alternativ.",
  addLoop: (code: number) => `Lägg till fjäril på ${code}`,
  removeLoop: "Ta bort fjärilen",
  addFork: (from: string, to: string) => `Lägg till gaffling på ${from}–${to}`,
  removeFork: "Ta bort gafflingen",
  addControl: "Lägg till kontroll",
  addControlCode: "Kod",
  removeControl: (code: number) => `Ta bort kontroll ${code}`,
  invalidCode: "Skriv en kontrollkod (ett heltal).",
  forkLegend: (number: number, letters: string) => `Gaffling ${number} (${letters})`,
  loopLegend: (center: number, letters: string) => `Fjäril vid ${center} (${letters})`,
  branchField: (letter: string) => `Alternativ ${letter}`,
  loopField: (letter: string) => `Slinga ${letter}`,
  addBranch: "Lägg till alternativ",
  addLoopBranch: "Lägg till slinga",
  removeBranch: (letter: string) => `Ta bort ${letter}`,
  branchHelp: "Kontrollkoder med mellanslag, t.ex. 41 42.",
  selectionHelp: "Välj en kontroll eller sträcka i bilden.",
  generated: (count: number) => plural(count, "variant", "varianter"),
  generatedTitle: "Varianterna som banan ger",
  noForks: "Ingen gaffling än: banan sparas som en vanlig bana.",
  previewForking: (variants: number, removed: number, renamed: number, reassigned: number) => [
    `${plural(variants, "variant", "varianter")}.`,
    removed > 0 ? `${plural(removed, "variant", "varianter")} försvinner.` : "",
    renamed > 0 ? `${renamed} löpare behåller sin kontrollföljd under en ny kod.` : "",
    reassigned > 0 ? `${reassigned} löpare får en ny variant genom fördelningen.` : ""
  ].filter(Boolean).join(" "),
  // ADR-0175, tillägg 2026-11-12: en rättad kontrollkod ändrar varianten men inte koden (kartorna är tryckta med koden).
  previewChanged: (codes: readonly string[]) =>
    `${codes.length === 1 ? "Varianten" : "Varianterna"} ${codes.join(", ")} får ändrade kontroller. Löparna behåller sin kod; ` +
    "avlästa räknas om mot de nya kontrollerna.",
  // ADR-0198: bortvalda varianter ur banläggningen.
  previewExcluded: (codes: readonly string[]) =>
    `${codes.length === 1 ? "Varianten" : "Varianterna"} ${codes.join(", ")} är bortvald${codes.length === 1 ? "" : "a"} i banläggningen och kommer inte med.`,
  previewStaleExcluded: (codes: readonly string[]) =>
    `Bortval i banläggningen som inte längre stämmer med någon variant: ${codes.join(", ")}. De gäller inte efter ändringen; ` +
    "välj bort på nytt i banläggningen om det behövs.",
  saved: (recalculated: number) => recalculated === 0 ? "Gafflingarna är sparade." : `Gafflingarna är sparade. ${recalculated} resultat räknades om.`,
  // ADR-0175, tillägg 2026-11-12 (b): bokstäverna står kvar; löparna vars kod byts visas med namn, före och efter.
  lettersKept: "Bokstäverna står kvar på sina alternativ när ett annat tas bort (t.ex. A, C), så att tryckta kartor stämmer. Ett nytt alternativ får en bokstav som inte har använts.",
  entryChangesTitle: "Löpare som byter variant",
  entryChange: (name: string, className: string, leg: number | undefined, before: string, after: string | null, newControls: boolean, saved: boolean) =>
    `${name} · ${className}${leg === undefined ? "" : ` · sträcka ${leg}`}: ${before} → ` +
    (after !== null ? after : saved ? "utan variant (välj i lagvyn)" : leg === undefined ? "ny variant vid sparandet" : "utan variant (välj i lagvyn)") +
    (newControls ? " · ny karta behövs" : " · samma kontroller"),
  savedChanges: (rows: readonly string[]) => rows.length === 0 ? "" : ` Byter variant (ny karta där det står): ${rows.join("; ")}.`,
  problem: (problem: ForkingProblem) => {
    switch (problem.kind) {
      case "EMPTY_COURSE": return "Banan behöver minst en kontroll.";
      case "TOO_FEW_BRANCHES": return "En gaffling eller fjäril behöver minst två alternativ.";
      case "TOO_MANY_BRANCHES": return "En gaffling eller fjäril får ha högst fyra alternativ.";
      case "EMPTY_BRANCH": return "Varje alternativ och slinga behöver minst en kontroll.";
      case "SAME_BRANCHES": return "Två alternativ har samma kontroller.";
      case "LOOP_CONTAINS_CENTER": return "En slinga får inte innehålla fjärilens mittkontroll.";
      case "TOO_MANY_LETTERS": return "Banan har för många alternativ (högst 26 bokstäver).";
      case "INVALID_LETTERS": return "Alternativens bokstäver stämmer inte (en bokstav A–Z per alternativ, ingen två gånger).";
      case "TOO_MANY_VARIANTS": return `Banan ger ${problem.count} varianter; högst 100 går.`;
    }
  },
  // Resultatlistan och deltagarsidan
  showForking: "Visa gafflingar",
  variantLength: (code: string, meters: number | null, difference: number | null) =>
    `Variant ${code}${meters === null ? "" : ` · ${km(meters)}`}${difference ? ` (+${difference} m)` : ""}`,
  loopOrder: "Siffrorna visar i vilken ordning slingorna sprangs.",
  // Sträcktidsanalysen
  byCommon: "Samlat",
  byLeg: "Per sträcka",
  byVariant: "Per variant",
  splitModeLabel: "Jämför sträckor",
  legHeading: (from: string, to: string) => `${from}–${to}`,
  /** Samlad tabell (ägaren 2026-12-01): gafflad sträcka mellan två gemensamma kontroller. */
  helpCommonList: "Gafflade sträckor (märkta gafflad) är tiden mellan kontrollerna som alla passerar, oavsett gren.",
  forkedLeg: "gafflad",
  forkedLegLabel: (from: string, to: string) => `Gafflad sträcka ${from}–${to}: tiden mellan kontrollerna, oavsett gren`,
  helpCommon: "Klassen har gafflade banor. Alla jämförs i en tabell: kontrollerna som alla passerar är kolumner, och en gafflad sträcka " +
    "(märkt gafflad) är tiden mellan två sådana kontroller, oavsett gren. Välj Per sträcka eller Per variant för grenarna var för sig."
} as const;
