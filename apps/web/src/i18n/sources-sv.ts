import { EVENTOR_KEY_PLACE } from "./club-affiliation-sv";
import type { EventorConnectionOutcome, RunnerDatabaseRefreshOutcome, SyncField, SyncNote, SyncRow } from "@o-tid/contracts";
import { plural } from "./plural";

/** ADR-0170 beslut 4: Eventor och banfiler, med skillnader som godkänns. */
export const sourcesSv = {
  eventor: {
    title: "Eventor",
    help: "Hämta klasser och anmälningar med bricka från Eventor. Du kan läsa in igen när anmälningarna ändras.",
    serverMissing: "Eventor är inte påslaget på den här servern. Den som driver O-Tid behöver slå på det (se drift-instruktionen).",
    serverInvalid: "Eventor är felinställt på den här servern. Den som driver O-Tid behöver rätta det (se drift-instruktionen).",
    keyLabel: "Klubbens API-nyckel",
    keyHelp: `Finns i Eventor under ${EVENTOR_KEY_PLACE} (bara klubbens administratörer i Eventor kommer åt den). Nyckeln sparas krypterad och visas aldrig igen.`,
    saveKey: "Spara nyckel",
    keySaved: "Nyckel sparad",
    keyUnreadable: "Den sparade nyckeln kan inte läsas eftersom serverns masternyckel har bytts. Spara klubbens nyckel igen.",
    replaceKey: "Byt nyckel",
    removeKey: "Ta bort nyckel",
    cancel: "Avbryt",
    test: "Testa anslutningen",
    connectedAs: (club: string) => `Ansluten som ${club}`,
    outcome: {
      CONNECTED: "Anslutningen fungerar.",
      REJECTED: "Eventor godkände inte nyckeln. Kontrollera att hela nyckeln kom med.",
      UNAVAILABLE: "Eventor svarar inte just nu. Försök igen om en stund.",
      NOT_CONFIGURED: "Eventor är inte påslaget på servern (se drift-instruktionen).",
      NO_KEY: "Spara klubbens API-nyckel först.",
      KEY_UNREADABLE: "Den sparade nyckeln kan inte läsas. Spara klubbens nyckel igen."
    } satisfies Record<EventorConnectionOutcome, string>,
    eventTitle: "Tävling i Eventor",
    noEvent: "Ingen tävling vald.",
    showEvents: "Visa klubbens tävlingar",
    eventsEmpty: "Klubben har inga tävlingar i Eventor under det senaste året eller nästa år.",
    chooseEvent: "Välj tävling",
    choose: "Välj",
    pasteLabel: "Eller klistra in tävlingens nummer i Eventor",
    pasteHelp: "Numret står i tävlingens adress, t.ex. eventor.orientering.se/Events/Show/47110.",
    changeEvent: "Byt tävling",
    eventNotFound: "Tävlingen finns inte i Eventor. Kontrollera numret.",
    eventForm: { INDIVIDUAL: "individuell", RELAY: "stafett", OTHER: "annan form" },
    eventLine: (name: string, date: string, form: string, id: string) => `${name} · ${date} · ${form} · nummer ${id}`,
    fetch: "Hämta från Eventor",
    update: "Uppdatera från Eventor",
    fetching: "Hämtar från Eventor …",
    lastUpdated: (when: string) => `Senast uppdaterad från Eventor ${when}`,
    neverUpdated: "Inget har hämtats från Eventor ännu.",
    problem: {
      NOT_CONFIGURED: "Eventor är inte påslaget på servern (se drift-instruktionen).",
      NO_KEY: "Spara klubbens API-nyckel först.",
      KEY_UNREADABLE: "Den sparade nyckeln kan inte läsas. Spara klubbens nyckel igen.",
      NO_EVENT: "Välj tävlingen i Eventor först.",
      REJECTED: "Eventor godkände inte nyckeln.",
      UNAVAILABLE: "Eventor svarar inte just nu. Försök igen om en stund.",
      NOT_FOUND: "Tävlingen finns inte längre i Eventor."
    },
    failed: "Det gick inte att nå servern. Försök igen.",
    retry: "Försök igen"
  },
  /** PLAN.md steg 29: löpardatabasen från Eventor. */
  runnerDatabase: {
    title: "Löpardatabasen",
    help: "Klubbens löpare med bricka och Eventors klubbar. Ger förslag vid okänd bricka i avläsningen (även utan nät) och i Ny deltagare. " +
      "Bara administratörer och funktionärer ser den, aldrig publikt.",
    needsClub: "Testa anslutningen till Eventor först, så att klubben är känd.",
    empty: "Ingen löpardatabas hämtad ännu.",
    summary: (when: string, runners: number, cards: number, clubs: number, wholeCountry: boolean) =>
      `Uppdaterad ${when} · ${runners} löpare · ${cards} brickor · ${clubs} klubbar${wholeCountry ? " · hela Sverige" : ""}`,
    offline: (count: number, club: string, extra: number, truncated: boolean) => `Utan nät i avläsningen: ${count} löpare från ${club}` +
      `${extra > 0 ? ` och ${plural(extra, "klubb till", "klubbar till")}` : ""}${truncated ? " (fler finns, de söks när nätet finns)" : ""}.`,
    wholeCountryOnline: "Övriga löpare i hela Sverige söks på servern när nätet finns.",
    extraTitle: "Fler klubbar i avläsningen",
    extraHelp: "Klubbar vars löpare också ska finnas med utan nät, t.ex. grannklubbar. Gäller från nästa uppdatering.",
    extraLabel: "Lägg till klubb",
    addClub: "Lägg till",
    removeClub: (name: string) => `Ta bort ${name}`,
    unknownClub: "Välj en klubb ur listan.",
    wholeCountry: "Ta med hela Sverige (stor hämtning)",
    wholeCountryHelp: "Hämtas packad från Eventor och sparas på servern i bakgrunden; det kan ta några minuter och du kan lämna sidan " +
      "under tiden. Hela landet söks på servern; utan nät finns bara klubbarna ovan.",
    refresh: "Uppdatera löpardatabasen från Eventor",
    refreshing: "Startar uppdateringen …",
    progress: {
      FETCHING: "Hämtar från Eventor …",
      UNPACKING: (runners: number) => `Packar upp och läser … ${runners.toLocaleString("sv-SE")} löpare hittills`,
      SAVING: (runners: number) => `Sparar … ${runners.toLocaleString("sv-SE")} löpare`
    },
    progressWholeCountry: "Hela Sverige tar några minuter. Du kan lämna sidan; uppdateringen fortsätter på servern.",
    interrupted: "Uppdateringen avbröts (servern kan ha startats om). Den gamla löpardatabasen finns kvar. Försök igen.",
    remove: "Radera löpardatabasen",
    removeConfirm: "Radera löpardatabasen? Löparna och klubbarna tas bort från servern. Anmälda och avläsningar påverkas inte.",
    removeYes: "Ja, radera",
    removed: "Löpardatabasen är raderad.",
    outcome: {
      REFRESHED: "Löpardatabasen är uppdaterad.",
      STARTED: "Uppdateringen har startat.",
      ALREADY_RUNNING: "En uppdatering för klubben pågår redan. Läget visas här.",
      NO_ORGANISATION: "Testa anslutningen till Eventor först, så att klubben är känd.",
      NOT_CONFIGURED: "Eventor är inte påslaget på servern (se drift-instruktionen).",
      NO_KEY: "Spara klubbens API-nyckel först.",
      KEY_UNREADABLE: "Den sparade nyckeln kan inte läsas. Spara klubbens nyckel igen.",
      REJECTED: "Eventor godkände inte nyckeln.",
      UNAVAILABLE: "Eventor svarar inte just nu. Försök igen om en stund. Den gamla löpardatabasen finns kvar.",
      INVALID: "Svaret från Eventor gick inte att läsa (trasig eller oväntad fil). Försök igen om en stund. Den gamla löpardatabasen finns kvar.",
      TIMEOUT: "Eventor hann inte skicka alla löpare inom tidsgränsen (10 minuter för hela Sverige). Försök igen senare, eller hämta bara klubbarna.",
      TOO_LARGE: "Svaret från Eventor var större än gränsen (128 MB packat, 512 MB uppackat). Hämta bara klubbarna, utan hela Sverige."
    } satisfies Record<RunnerDatabaseRefreshOutcome, string>,
    failed: "Det gick inte att nå servern. Försök igen."
  },
  courseFile: {
    title: "Banfil",
    help: "Läs in banor, gafflingar och vilka klasser som springer vilken bana från OCAD, Purple Pen eller Condes (IOF XML 3.0).",
    fileLabel: "Banfil (IOF XML)",
    fileHelp: "Exportera banorna som IOF XML 3.0 (CourseData) från banläggningsprogrammet.",
    read: "Läs in banfil",
    readAgain: "Läs in ny banfil",
    reading: "Läser banfilen …",
    lastRead: (file: string, when: string) => `Senast inläst: ${file} ${when}`,
    chooseFile: "Välj en fil först.",
    invalid: "Filen är ingen banfil i IOF XML 3.0 (CourseData). Exportera banorna på nytt och försök igen.",
    tooLarge: "Filen är för stor.",
    failed: "Det gick inte att nå servern. Försök igen."
  },
  review: {
    title: (source: string) => `Skillnader mot ${source}`,
    summary: (counts: { new: number; changed: number; withdrawn: number; conflicts: number; unchanged: number }) => [
      counts.new > 0 ? `${counts.new} nya` : "", counts.changed > 0 ? `${counts.changed} ändrade` : "",
      counts.withdrawn > 0 ? `${counts.withdrawn} strukna` : "", counts.conflicts > 0 ? `${counts.conflicts} att lösa själv` : "",
      `${counts.unchanged} oförändrade`].filter(Boolean).join(" · "),
    nothing: "Inget har ändrats sedan förra gången. Inget att godkänna.",
    groups: { NEW: "Nya", CHANGED: "Ändrade", WITHDRAWN: "Strukna", CONFLICT: "Att lösa själv" } satisfies Record<SyncRow["kind"], string>,
    kindSymbol: { NEW: "+", CHANGED: "~", WITHDRAWN: "−", CONFLICT: "!" } satisfies Record<SyncRow["kind"], string>,
    subject: { CLASS: "Klass", ENTRY: "Deltagare", TEAM: "Lag", COURSE: "Bana", CONTROL: "Kontroll" } satisfies Record<SyncRow["subject"], string>,
    field: { NAME: "Namn", CLUB: "Klubb", CLASS: "Klass", CARD: "Bricka", COURSE: "Bana", CONTROLS: "Kontroller", VARIANTS: "Variant",
      LENGTH: "Längd", CLIMB: "Stigning", TEAM_NAME: "Lagnamn", CLASS_NAME: "Klassnamn", LEGS: "Sträcka", POINTS: "Poäng" } satisfies Record<SyncField, string>,
    none: "–",
    becomes: "blir",
    withdrawnHelp: "Blir ej start. Deltagaren och historiken finns kvar.",
    legs: (count: string) => `${count} sträckor`,
    matchedByName: "matchad på namn",
    readOut: "har läst ut",
    always: "Skapas alltid",
    include: (label: string) => `Ta med ${label}`,
    note: {
      WITHDRAWN_READ_OUT: "Struken i källan men har redan läst ut. Resultatet behålls; ändra status på deltagarkortet om löparen ska strykas.",
      WITHDRAWN_HAS_RESULT: "Struken i källan men har redan ett resultat. Ändra status på deltagarkortet om det behövs.",
      CARD_IN_USE: "Brickan används redan av en annan deltagare. Byt bricka på deltagarkortet och läs in igen.",
      CARD_AFTER_READOUT: "Har läst ut med den gamla brickan; resultatet behålls.",
      TEAM_CLASS_CHANGED: "Laget har bytt klass i Eventor. Flytta laget under Lag.",
      RELAY_CLASS_MISMATCH: "Klassen är stafett i ena källan men inte i den andra. Ändra klassen och läs in igen.",
      CLASS_CANCELLED: "Klassen är inställd i Eventor. Klassen och dess deltagare finns kvar här.",
      NOT_IN_FILE: "Banan finns inte i den nya filen. Den tas inte bort; ändra eller ta bort den själv om den inte ska användas.",
      COURSE_IN_USE: "Banan används av klasser här.",
      // ADR-0170 tillägg 2026-12-05.
      REENTERED_STRUCK: "Anmäld igen i Eventor – struken i O-Tid. Återställs om raden är vald.",
      REENTERED_LATE: "Anmäld igen i Eventor – återbud i O-Tid. Återställs om raden är vald.",
      REENTERED_DID_NOT_START: "Anmäld igen i Eventor – står som ej start. Ej start tas bort om raden är vald.",
      STRUCK_IN_OTID: "Anmäld i Eventor men struken för hand i O-Tid. Inget görs: ta bort anmälan i Eventor, eller lägg till löparen igen som efteranmäld.",
      REENTERED_CLASS_FULL: "Anmäld igen i Eventor – men klassen är full i O-Tid. Strykningen ligger kvar: höj klassens Max antal och uppdatera igen."
    } satisfies Record<SyncNote, string>,
    consequenceTitle: "Så påverkas resultaten",
    noResults: "Ingen av ändringarna påverkar resultat.",
    // ADR-0175, tillägg 2026-11-12 (c): tilldelade löpare vars variant ändras av banfilen (namn, kod, före → efter).
    variantChangesTitle: (count: number) => count === 1 ? "1 löpare med tilldelad variant får andra kontroller. Kartan kan behöva bytas:"
      : `${count} löpare med tilldelad variant får andra kontroller. Kartorna kan behöva bytas:`,
    variantChange: (name: string, className: string, leg: number | undefined, code: string, before: readonly number[], after: readonly number[] | null,
      reassigned = false, codeAfter?: string) =>
      `${name} · ${className}${leg === undefined ? "" : ` · sträcka ${leg}`}: ${code} ${before.join(" ")} → ` +
      (after !== null ? `${codeAfter ? `${codeAfter} ` : ""}${after.join(" ")}` : reassigned ? "koden finns inte längre; får en ny variant (den minst använda i klassen)"
        : "koden finns inte längre (ge en ny variant)"),
    cardsKept: (count: number) => count === 1 ? "1 löpare har läst ut och får ny bricka. Resultatet behålls." : `${count} löpare har läst ut och får ny bricka. Resultaten behålls.`,
    apply: (count: number) => count === 1 ? "Godkänn 1 ändring" : `Godkänn ${count} ändringar`,
    applyAndRecalculate: (count: number) => count === 1 ? "Godkänn 1 ändring och räkna om" : `Godkänn ${count} ändringar och räkna om`,
    cancel: "Avbryt",
    stale: "Något har ändrats under tiden. Läs in källan igen.",
    consequenceChanged: "Beskedet har ändrats. Granska det nya beskedet och godkänn igen.",
    applied: (count: number, recalculated: number) => `${plural(count, "ändring", "ändringar")} har sparats` +
      (recalculated > 0 ? `, ${recalculated} resultat har räknats om.` : "."),
    failed: "Ändringarna kunde inte sparas. Försök igen."
  }
} as const;
