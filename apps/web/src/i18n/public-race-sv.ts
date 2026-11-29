/** ADR-0172 beslut 4: startsidan, tävlingssidan, förhandsvisningen, QR-sidan och publiceringen i arbetsytan. */
export const publicRaceSv = {
  home: {
    title: "Hitta din tävling",
    intro: "Startlistor, resultat och sträcktider från tävlingar och träningar som tar tid med O-Tid.",
    searchLabel: "Sök tävling",
    searchPlaceholder: "Sök tävling, till exempel Natt-KM",
    search: "Sök",
    showAll: "Visa alla",
    searchHeading: (query: string) => `Sökträffar för ”${query}”`,
    ongoing: "Pågår nu",
    upcoming: "Kommande",
    recent: "Genomförda",
    showMore: "Visa fler genomförda",
    noneAtAll: "Inga publicerade tävlingar just nu.",
    paintingCaption: "Veckans målning",
    noMatch: (query: string) => `Ingen publicerad tävling matchar ”${query}”.`,
    myRaces: "Mitt O-Tid",
    accountNavigation: "Konto",
    introFilm: "Se vad O-Tid kan (film)",
    mapFilm: "Så fungerar kartritningen (film)",
    paintingAlt: (title: string) => `Veckans målning: ${title} av Emm Berring`
  },
  links: { startList: "Startlista", results: "Resultat", splits: "Sträcktider", live: "Live", today: "I dag", ongoing: "Pågår" },
  hub: {
    navigation: "Tävlingssidan",
    back: "‹ Tävlingssidan",
    startList: "Startlista",
    results: "Resultat",
    routesHelp: "Löparnas vägval på kartan. Öppna från sträcktidsanalysen.",
    lastUpdate: "Senast uppdaterad",
    address: "Adress till sidan"
  },
  /** Steg F6 (skisserna D03–D06, D09): tävlingssidans definitionsruta och rutnät, och listsidornas huvud med flikar. */
  page: {
    allRaces: "Alla tävlingar",
    tabs: "Tävlingens sidor",
    toHub: "Till tävlingssidan",
    date: "Datum",
    firstStart: "Första start",
    type: "Typ",
    organiser: "Arrangör",
    resultsBefore: "Efter tävlingen",
    resultsNow: "Uppdateras nu",
    perClass: "Per klass",
    perLeg: "Per sträcka",
    startListLater: "Inte publicerad ännu",
    /** Översynen 2026-11-29 (C, docs/form.md «Rutnätet på tävlingssidan»): Anmäl dig som en av vägarna när registreringen är öppen. */
    signUp: "Anmäl dig", signUpHelp: "Registrera din bricka",
    liveBefore: "På tävlingsdagen",
    liveNow: "Pågår",
    liveAfter: "Avslutad",
    routes: "Vägval",
    pictureCaption: "Arrangörens bild.",
    clubPicture: (club: string) => `${club}s bild`,
    eventPicture: (event: string) => `Bild för ${event}`
  },
  preview: {
    banner: "Förhandsvisning – inte publicerad",
    help: "Bara du och andra med behörighet på tävlingen ser sidan. Publicera tävlingen i arbetsytan när den ska synas för alla."
  },
  notPublished: {
    title: "Tävlingen är inte publicerad",
    help: "Tävlingen finns inte eller är inte publicerad ännu. Arrangören publicerar den när den är klar.",
    organizer: "Arrangör? Logga in för att förhandsvisa din tävling.",
    home: "Till startsidan"
  },
  resultNotFound: {
    title: "Resultatet finns inte",
    help: "Resultatet finns inte längre, eller så är tävlingen inte publicerad."
  },
  qr: {
    title: "QR-kod att skriva ut",
    line: "Resultat och sträcktider",
    scan: "Skanna koden eller gå till",
    print: "Skriv ut",
    size: "Storlek",
    a4: "Hel sida (A4)",
    a5: "Halv sida (A5)",
    image: (name: string) => `QR-kod till tävlingssidan för ${name}`
  },
  publish: {
    title: "Publicera",
    help: "När tävlingen är publicerad syns tävlingssidan för alla och tävlingen finns på startsidan. Resultaten syns när löparna läser av.",
    startListRelation: "Startlistan har en egen publicering under Start och syns först när du publicerar den där.",
    published: (when: string) => `Publicerad ${when}. Tävlingssidan syns för alla.`,
    unpublished: "Inte publicerad. Bara du och andra med behörighet ser tävlingssidan (förhandsvisning).",
    hidden: "Dold av den som driver O-Tid. Tävlingen syns inte publikt även om den är publicerad.",
    status: { published: "Publicerad", unpublished: "Inte publicerad", hidden: "Dold" },
    publish: "Publicera tävlingen",
    unpublish: "Sluta publicera",
    publishedNow: "Tävlingen är publicerad.",
    unpublishedNow: "Tävlingen är inte längre publicerad.",
    failed: "Det gick inte att ändra publiceringen. Försök igen.",
    page: "Tävlingssidan",
    openPage: "Öppna tävlingssidan",
    previewPage: "Förhandsvisa tävlingssidan",
    printQr: "Skriv ut QR-kod",
    newTab: "öppnas i ny flik",
    /** Steg F7 (C03): adressen i definitionsrutan och vägen till startlistans publicering. */
    address: "Adress",
    toStart: "Till Start"
  }
};
