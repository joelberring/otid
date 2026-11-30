import { plural } from "./plural";

/** Steg 63 (ADR-0180): kontrollbeskrivningarna i banläggningen och på utskriftssidan. Kontroller nämns med kod. */
export const courseSettingDescriptionSv = {
  heading: "Kontrollbeskrivning",
  label: (course: string) => `Kontrollbeskrivning: ${course}`,
  help: "Klicka på en ruta (C–H) för att välja symbol. Klicka på en rad för att välja kontrollen på kartan.",
  failed: "Beskrivningen kunde inte ritas.",
  empty: "Banan har inga kontroller än.",
  row: (label: string) => `${label}: välj kontrollen`,
  box: (label: string, box: string, value: string | undefined) => `${label}, ruta ${box}${value ? `: ${value}` : ""}`,
  directive: (label: string, value: string | undefined) => `${label}, riktning${value ? `: ${value}` : ""}`,
  textLine: (label: string, before: boolean) => `${label}: textrad ${before ? "före" : "efter"}`,
  boxNames: {
    C: "vilket av objekten", D: "objekt", E: "objekt eller utseende", F: "mått eller kombination", G: "kontrollens läge", H: "övrigt",
    all: "riktning"
  } as Record<string, string>,
  picker: {
    heading: (label: string, box: string, name: string) => box === "all" ? `${label}, ${name}` : `${label}, ruta ${box} (${name})`,
    search: "Sök symbol",
    searchText: "Sök symbol eller skriv mått (t.ex. 2m eller 4x4)",
    options: "Symboler",
    recent: "Senast använd",
    none: "Ingen (töm rutan)",
    text: (value: string) => `Använd texten "${value}"`,
    nothing: "Ingen symbol heter så.",
    close: "Stäng",
    keys: "Pilarna flyttar, Enter väljer, Escape stänger."
  },
  steps: {
    label: "Stega mellan kontrollerna",
    previous: "Föregående kontroll",
    next: "Nästa kontroll",
    previousHelp: "Föregående kontroll i beskrivningen (tangent ,). Kartan går dit.",
    nextHelp: "Nästa kontroll i beskrivningen (tangent .). Kartan går dit.",
    position: (label: string, index: number, count: number) => `${label} · ${index} av ${count}`,
    none: (count: number) => `${count} kontroller – Nästa börjar på den första`
  },
  title: {
    hit: (title: string) => `Rubrik: ${title}. Dubbelklicka för att ändra.`,
    heading: "Rubrik",
    help: "Rubriken på beskrivningarna och kartorna. Enter sparar, Escape avbryter. | ger ny rad.",
    save: "Spara rubriken",
    cancel: "Avbryt",
    race: (name: string) => `Använd tävlingens namn (${name})`,
    own: "Egen rubrik i banläggningen.",
    fromRace: "Rubriken är tävlingens namn."
  },
  textLines: {
    heading: "Textrader",
    before: "Text före kontrollen",
    after: "Text efter kontrollen",
    save: "Spara texten",
    help: "Tomt fält tar bort raden.",
    courseOnly: (before: boolean, value: string) => `Bara på den här banan, ${before ? "före" : "efter"}: "${value}".`
  },
  settings: {
    heading: "Inställningar för beskrivningen",
    standard: "Standard",
    standards: { "2004": "IOF 2004", "2018": "IOF 2018" } as Record<string, string>,
    language: "Språk",
    languages: { sv: "Svenska", en: "English" } as Record<string, string>,
    kind: "Visa",
    kinds: { SYMBOLS: "Symboler", TEXT: "Text", SYMBOLS_AND_TEXT: "Symboler och text" } as Record<string, string>,
    stored: "Språk och visningssätt sparas i den här webbläsaren för tävlingen."
  },
  print: "Skriv ut beskrivningar",
  page: {
    title: "Kontrollbeskrivningar",
    help: "Välj banor och hur många av varje. Beskrivningarna läggs tätt på A4 att klippa ut. Skriv ut i 100 % skala.",
    loading: "Hämtar banläggningen …",
    failed: "Banläggningen kunde inte hämtas.",
    retry: "Försök igen",
    noSetting: "Det finns ingen banläggning än.",
    courses: "Banor",
    all: "Alla banor",
    allControls: "Alla kontroller",
    variants: "Varianter",
    allBranches: "Alla grenar",
    kind: "Visa",
    box: "Rutstorlek",
    boxSize: (value: number) => `${String(value).replace(".", ",")} mm`,
    copies: "Kopior per bana",
    language: "Språk",
    printButton: "Skriv ut",
    download: (name: string) => `Ladda ned SVG: ${name}`,
    pages: (count: number, items: number) => `${plural(count, "sida", "sidor")}, ${plural(items, "beskrivning", "beskrivningar")}.`,
    none: "Välj minst en bana.",
    scaled: "En beskrivning är större än sidan och har krympts.",
    sheet: (page: number, count: number) => `Sida ${page} av ${count}`,
    missing: (names: readonly string[]) => `Kommer inte med i utskriften (beskrivningen kunde inte räknas fram): ${names.join(", ")}.`,
    failedCourse: (name: string) => `Beskrivningen för ${name} kunde inte ritas.`
  }
};
