/** ADR-0223 del 3 (ägaren 2026-11-30): «Räta upp kartan» i banläggningen. */
const degrees = (value: number) => `${Math.abs(value).toLocaleString("sv-SE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°`;

export const mapRotationSv = {
  heading: "Räta upp kartan",
  help: "Kartfilen ändras inte. Banorna vrids med kartan; exporten till Livelox får kontrollernas riktiga koordinater.",
  measuring: "Mäter nordlinjerna …",
  lines: (value: number) => Math.abs(value) < 0.05 ? "Nordlinjerna i kartfilen är lodräta."
    : `Nordlinjerna lutar ${degrees(value)} ${value > 0 ? "medurs" : "moturs"}.`,
  noLines: "Kartan har inga nordlinjer (symbol 601).",
  magnetic: (value: number) => `Förslag ur georeferensen: ${degrees(value)} ${value > 0 ? "moturs" : "medurs"} mot dagens magnetiska nord.`,
  noSuggestion: "Inget förslag; ange vinkeln för hand.",
  rotated: (value: number) => `Kartan visas uppräknad ${degrees(value)} ${value > 0 ? "moturs" : "medurs"}.`,
  angle: "Vrid kartan (grader moturs, högst ±20)",
  angleHelp: "En decimal. Positivt vrider moturs, så att nordlinjer som lutar medurs blir lodräta.",
  run: "Räta upp kartan",
  remove: "Ta bort uppräkningen",
  invalid: "Vinkeln ska vara ett tal mellan −20 och 20.",
  locked: "Kartfilen är skyddad mot nedladdning och visas som bild; den kan inte rätas upp här.",
  noMap: "Ingen kartfil är inläst.",
  done: (value: number) => `Kartan och banorna är vridna ${degrees(value)}. Det går att ångra.`,
  removed: "Uppräkningen är borttagen; kartan och banorna är som i kartfilen."
};
