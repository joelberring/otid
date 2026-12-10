import { plural } from "./plural";

/** "Resultaten är klara" (PLAN.md steg 27): en knapp i stället för fastställande i två steg. */
export const resultsOfficialSv = {
  title: "Resultaten är klara",
  help: "När alla har kommit i mål och resultaten stämmer: tryck på knappen. Listorna märks Officiella resultat och du får IOF-filen att ladda upp i Eventor. Det går att ångra.",
  mark: "Resultaten är klara",
  markAgain: "Resultaten är klara igen",
  undo: "Gör resultaten preliminära igen",
  download: "Ladda ner IOF-fil för Eventor",
  official: (when: string) => `Officiella resultat sedan ${when}.`,
  changed: (when: string) =>
    `Resultaten har ändrats sedan de blev klara ${when}. Listorna visas som preliminära tills du trycker på knappen igen.`,
  preliminary: "Listorna visas som Preliminära resultat.",
  markedOfficial: "Resultaten är klara. Listorna visar Officiella resultat.",
  markedPreliminary: "Resultaten är preliminära igen.",
  blockedTitle: "Det här måste ordnas först:",
  blockedClass: (className: string, reasons: string) => `${className}: ${reasons}`,
  missingResults: "Några har inget resultat. Läs av dem, eller markera dem som ej start under Efterarbete.",
  /** Steg 38: hindret för en löpare och vad man gör åt det; "Öppna" visar deltagarkortet. */
  entryIssue: (className: string, name: string, what: string) => `${className}: ${name} ${what}`,
  entryIssues: {
    MISSING_RESULT_REVISION: "har inget resultat och kan vara kvar i skogen. Läs av brickan, eller sätt Ej start eller Brutit i deltagarkortet.",
    WITHDRAWN_DID_NOT_START: "har inget resultat sedan beslutet togs bort. Läs av brickan eller fatta ett nytt beslut i deltagarkortet.",
    LATEST_RESULT_UNPUBLISHED: "har ett resultat som inte är publicerat. Räkna om från avläsningen i deltagarkortet.",
    MISSING_COURSE_VARIANT: "saknar variant – välj variant i deltagarkortet. Stämplingarna passar ingen eller flera av banans varianter.",
    INVALID_RESULT_REVISION: "har ett resultat som inte går att kontrollera mot banan. Välj variant eller räkna om från avläsningen i deltagarkortet.",
    RESULT_CLASS_MISMATCH: "har ett resultat som bygger på en annan klass. Räkna om från avläsningen i deltagarkortet.",
    RESULT_COURSE_MISMATCH: "har ett resultat som bygger på en äldre bana. Räkna om från avläsningen i deltagarkortet.",
    STALE_RESULT_SNAPSHOT: "har ett resultat som bygger på en äldre bana eller klass. Räkna om från avläsningen i deltagarkortet."
  } as Partial<Record<string, string>>,
  /** Steg 38: felstämplade som inte är bekräftade stoppar inte, men visas som information. */
  unconfirmedMispunched: (count: number) => `${plural(count, "felstämplad är inte bekräftad", "felstämplade är inte bekräftade")}. Det stoppar inte att resultaten blir klara.`,
  openEntry: "Öppna",
  openEntryFor: (name: string) => `Öppna deltagarkortet för ${name}`,
  unknownCardsCount: (count: number) => `${plural(count, "okänd avläsning är inte kopplad", "okända avläsningar är inte kopplade")} – de kommer inte med i resultatet. Koppla eller avfärda dem under Avläsning → Okända brickor, eller fastställ ändå.`,
  acceptUnknown: "Fastställ ändå – de okända avläsningarna kommer inte med i resultatet",
  markAnyway: "Fastställ ändå",
  loading: "Läser in …",
  loadError: "Läget kunde inte läsas in.",
  conflict: "Resultaten ändrades medan du tryckte. Försök igen.",
  unreachable: "Kunde inte nå servern. Försök igen.",
  retry: "Försök igen",
  downloaded: "IOF-filen är nedladdad.",
  downloadError: "IOF-filen kunde inte laddas ner. Försök igen.",
  advanced: "Avancerat: fastställ en klass i taget",
  advancedHelp: "Behövs sällan. Fastställ en färdig klass medan andra klasser pågår. Resultaten är klara gör det för alla klasser.",
  /** Varför en klass eller tävlingen inte kan fastställas (koderna kommer från servern). */
  blockers: {
    EMPTY_CLASS: "Klassen är tom och finaliseras inte separat.",
    NO_ENTRIES: "Loppet saknar deltagare.",
    MISSING_RESULT_REVISION: "Minst en deltagare saknar resultat.",
    LATEST_RESULT_UNPUBLISHED: "Minst en deltagares senaste resultat är inte publicerat.",
    INVALID_RESULT_REVISION: "Minst ett resultat eller en bana kan inte kontrolleras.",
    MISSING_COURSE_VARIANT: "Minst en löpare i den gafflade klassen saknar variant.",
    RESULT_CLASS_MISMATCH: "Ett resultat tillhör inte deltagarens aktuella klass.",
    RESULT_COURSE_MISMATCH: "Ett resultat använder inte klassens aktuella bana.",
    STALE_RESULT_SNAPSHOT: "Minst ett resultat bygger på äldre uppgifter och behöver räknas om.",
    MIXED_COURSE_VERSIONS: "Klassens resultat bygger på olika lydelser av banan. Räkna om klassen.",
    TOO_MANY_RESULTS: "Det är för många resultat för att fastställa på en gång.",
    TOO_MANY_CLASSES: "Det är för många klasser för att fastställa på en gång.",
    UNKNOWN_CARD_UNRESOLVED: "Det finns olösta avläsningar med okänd bricka.",
    WITHDRAWN_DID_NOT_START: "Minst en deltagares aktuella manuella ej-startbeslut är återtaget och saknar ersättningsresultat.",
    MISSING_CLASS_FINALIZATION: "Minst en icke-tom klass saknar aktuell finalisering.",
    CLASS_FINALIZATION_OUTDATED: "Minst en klassfinalisering är inaktuell.",
    MULTI_RACE_EVENT: "Eventet innehåller flera lopp; detta snitt stödjer exakt ett lopp."
  }
} as const;
