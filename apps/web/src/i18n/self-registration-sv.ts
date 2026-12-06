/** Självregistrering på tävlingsdagen (PLAN.md steg 41): det publika formuläret och admins inställning. */
export const selfRegistrationSv = {
  title: "Registrera din bricka",
  intro: {
    party: "Skriv in numret på din bricka (SPORTident) och ditt namn, så känner baren igen dig.",
    race: "Skriv in numret på din bricka, ditt namn och välj klass, så är du anmäld."
  },
  cardNumber: "Bricknummer",
  cardHelp: "Siffrorna på brickan, till exempel 8123456.",
  givenName: "Förnamn",
  familyName: "Efternamn",
  club: "Klubb (valfri)",
  displayName: "Visningsnamn (valfritt)",
  displayNameHelp: (example: string) => `Visas på fest-sidan och i baren. Fullt namn visas aldrig där. Tomt: ${example}.`,
  receiptDisplayName: (name: string) => `Du visas som ${name}.`,
  className: "Klass",
  chooseClass: "Välj klass",
  /** Ägaren 2026-12-06: kartor kvar till klassens bana när arrangören räknar kartorna. */
  mapsLeft: (count: number) => count === 0 ? "inga kartor kvar" : count === 1 ? "1 karta kvar" : `${count} kartor kvar`,
  submit: "Registrera",
  saving: "Registrerar …",
  /** Steg 46: vad som visas publikt, per slag. */
  privacy: {
    /**
     * Användartest 2026-11-12: bara listorna som tävlingssidan faktiskt visar (startlistan när en är publicerad; okänt =
     * tävlingens publika listor) och gruppens namnregel (ADR-0189 beslut 7).
     */
    race: (startList: boolean | undefined, names: "FULL" | "FIRST" | "NONE") =>
      `${names === "FULL" ? "Namn, klubb och klass" : names === "FIRST" ? "Förnamn, klubb och klass" : "Klubb och klass"} syns ${
        startList === undefined ? "i tävlingens publika listor" : startList ? "i den publika startlistan och resultatlistan" : "i den publika resultatlistan"
      }, märkt ”självreg.”.${names === "NONE" ? " Ditt namn visas inte publikt." : ""}`,
    party: "Namnet kopplas till brickan och syns för arrangören och i baren. Fest-sidan visar inga namn.",
    partyNames: "Dina köp visas med ditt visningsnamn på den här sidan. Fullt namn syns bara för arrangören och i baren."
  },
  privacyLink: "Om personuppgifter",
  receipt: (card: string, name: string) => `Klart! Bricka ${card} är kopplad till ${name}.`,
  receiptClass: (className: string) => `Du är anmäld i ${className}.`,
  again: "Registrera en bricka till",
  /** Kvittot som webbläsaren minns (användartest 2026-11-12). */
  stored: (name: string, className: string, card: string) => `Du är anmäld: ${[name, className, `bricka ${card}`].filter(Boolean).join(", ")}`,
  trap: "Lämna tomt",
  errors: {
    cardNumber: "Skriv bricknumret med siffror (1–9 999 999).",
    givenName: "Skriv ditt förnamn (högst 60 tecken).",
    familyName: "Skriv ditt efternamn (högst 60 tecken).",
    club: "Klubben får vara högst 80 tecken och innehålla bokstäver.",
    classId: "Välj en klass.",
    displayName: "Visningsnamnet får vara högst 40 tecken och innehålla bokstäver.",
    taken: "Brickan är redan registrerad. Kontakta arrangören.",
    // Steg 44: en festpinne med köp men utan namn namnges i bardisken.
    hasPurchases: "Brickan har redan köp i kväll – gå till bardisken så hjälper personalen dig.",
    full: "Klassen är full. Välj en annan klass eller kontakta arrangören.",
    noMaps: "Inga kartor kvar till klassens bana – anmäl dig i sekretariatet.",
    closed: "Självregistreringen är stängd just nu.",
    rateLimited: "För många registreringar på kort tid. Vänta några minuter och försök igen.",
    failed: "Registreringen kunde inte sparas. Försök igen."
  },
  setting: {
    label: "Tillåt självregistrering (direktanmälan)",
    help: "Alla kan registrera en ny bricka med namn på den publika sidan utan att logga in, från att du kryssar i till och med tävlingsdagen, när tävlingen är publicerad.",
    helpParty: "Gästerna kan koppla sitt namn till sin bricka på fest-sidan utan att logga in, på festens dag och natten efter till kl 06, när festen är publicerad.",
    on: "Självregistreringen är på.",
    off: "Självregistreringen är av.",
    failed: "Inställningen kunde inte sparas.",
    /** Ägaren 2026-12-06. */
    mapsLabel: "Direktanmälan bara så länge det finns kartor kvar",
    mapsHelp: "Räknar per bana och variant: tryckta kartor (ur utskriften i Kartor till starten) minus anmälda. Den direktanmälda får en variant som har en karta kvar. När kartorna är slut hänvisas till sekretariatet.",
    mapsOn: "Direktanmälan räknar nu kartorna.",
    mapsOff: "Direktanmälan räknar inte kartorna."
  },
  settingTitle: "Självregistrering",
  selfRegistered: "Självregistrerad",
  /** Steg 46: under Anmälda. */
  cleanup: {
    title: "Självregistrerade som inte läst ut",
    load: "Stryk alla självregistrerade som inte läst ut",
    help: "De här har registrerat sig själva och har ingen avläsning eller något beslut. Strukna försvinner från alla listor och brickan blir ledig. Inget tas bort.",
    count: (count: number) => count === 1 ? "1 självregistrerad som inte läst ut" : `${count} självregistrerade som inte läst ut`,
    none: "Inga självregistrerade att stryka.",
    confirm: (count: number) => count === 1 ? "Stryk 1 självregistrerad" : `Stryk ${count} självregistrerade`,
    cancel: "Avbryt",
    retry: "Försök igen",
    saved: (struck: number, skipped: number) => `${struck === 1 ? "1 självregistrerad är struken" : `${struck} självregistrerade är strukna`}.` +
      (skipped > 0 ? ` ${skipped} lämnades kvar eftersom de har läst ut eller ändrats under tiden.` : ""),
    loadError: "Listan kunde inte hämtas. Försök igen.",
    saveError: "Inget ströks. Försök igen."
  }
} as const;
