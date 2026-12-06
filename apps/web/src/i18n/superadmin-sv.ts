import { plural } from "./plural";

/** Superadminsidan (ADR-0172 beslut 2). */
export const superadminSv = {
  title: "Superadmin",
  /** Steg F8: avsnittsmenyn. */
  sectionsLabel: "Superadmins avsnitt",
  news: "Nyheter",
  intro: "Alla konton och tävlingar. Varje åtgärd kräver ett skäl och loggas med vem och när.",
  loading: "Hämtar …",
  forbidden: "Den här sidan är bara för superadmin.",
  notLoggedIn: "Logga in med ett superadminkonto.",
  accounts: "Konton",
  accountsHelp: (shown: number, total: number) => shown < total ? `Visar de ${shown} senaste av ${total}. Sök för att hitta fler.`
    : `${plural(total, "konto", "konton")}, nyast först.`,
  searchAccounts: "Sök e-post eller namn",
  races: "Tävlingar",
  racesHelp: (shown: number, total: number) => shown < total ? `Visar de ${shown} senaste av ${total}. Sök för att hitta fler.`
    : `${plural(total, "tävling", "tävlingar")}, nyast först.`,
  searchRaces: "Sök tävling, lopp eller ägare",
  search: "Sök",
  noAccounts: "Inga konton matchar.",
  noRaces: "Inga tävlingar matchar.",
  columns: {
    email: "E-post", name: "Namn", created: "Skapat", lastLogin: "Senast inloggad", events: "Tävlingar", status: "Status",
    race: "Tävling", date: "Datum", owner: "Ägare", type: "Typ", actions: "Åtgärder"
  },
  never: "aldrig",
  noOwner: "ingen",
  status: { active: "Aktivt", blocked: "Spärrat", superadmin: "Superadmin", visible: "Synlig", hidden: "Dold",
    unverified: "Obekräftad adress" },
  action: {
    HIDE_RACE: "Dölj", UNHIDE_RACE: "Visa", DELETE_EVENT: "Ta bort", BLOCK_ACCOUNT: "Spärra", UNBLOCK_ACCOUNT: "Släpp spärr",
    DELETE_ACCOUNT: "Ta bort", CREATE_RESET_LINK: "Återställningslänk", VERIFY_EMAIL: "Bekräfta adressen", SET_ACCOUNT_LIMITS: "Gränser", SET_INSTALLATION_LIMITS: "Ändra", MIGRATE_MAP_CONTENT_NOW: "Flytta nu",
    SET_CLUB_LIMITS: "Gräns", GRANT_SUPERADMIN: "Gav superadmin", REVOKE_SUPERADMIN: "Tog bort superadmin"
  },
  logAction: {
    HIDE_RACE: "Dolde tävling", UNHIDE_RACE: "Visade tävling", DELETE_EVENT: "Tog bort tävling", BLOCK_ACCOUNT: "Spärrade konto",
    UNBLOCK_ACCOUNT: "Släppte spärr", DELETE_ACCOUNT: "Tog bort konto", CREATE_RESET_LINK: "Skapade återställningslänk",
    VERIFY_EMAIL: "Bekräftade adress", SET_ACCOUNT_LIMITS: "Ändrade gränser", SET_INSTALLATION_LIMITS: "Ändrade installationens gränser", MIGRATE_MAP_CONTENT_NOW: "Startade flytten till förrådet", SET_CLUB_LIMITS: "Ändrade klubbens gräns", GRANT_SUPERADMIN: "Gav superadmin", REVOKE_SUPERADMIN: "Tog bort superadmin"
  },
  confirmTitle: {
    HIDE_RACE: "Dölj tävlingen från de publika sidorna", UNHIDE_RACE: "Visa tävlingen på de publika sidorna igen",
    DELETE_EVENT: "Ta bort tävlingen med all data", BLOCK_ACCOUNT: "Spärra kontot", UNBLOCK_ACCOUNT: "Släpp spärren",
    DELETE_ACCOUNT: "Ta bort kontot", CREATE_RESET_LINK: "Skapa återställningslänk", VERIFY_EMAIL: "Bekräfta kontots e-postadress",
    SET_ACCOUNT_LIMITS: "Ändra kontots gränser", SET_INSTALLATION_LIMITS: "Ändra installationens gränser",
    MIGRATE_MAP_CONTENT_NOW: "Flytta kartinnehåll till förrådet nu",
    SET_CLUB_LIMITS: "Ändra klubbens gräns för lagring"
  },
  confirmHelp: {
    HIDE_RACE: "Startlistor, resultat och sträcktider slutar synas för besökare. Arrangören ser tävlingen som vanligt.",
    UNHIDE_RACE: "Tävlingen syns igen för besökare.",
    DELETE_EVENT: "Allt tas bort: anmälda, råa avläsningar, radiostämplingar, resultat, karta, rutter och Eventor-koppling. Det går inte att ångra.",
    BLOCK_ACCOUNT: "Kontot loggas ut överallt och kan inte logga in förrän spärren släpps.",
    UNBLOCK_ACCOUNT: "Kontot kan logga in igen. Gamla inloggningar gäller inte.",
    DELETE_ACCOUNT: "Kontot och tävlingarna det äger tas bort. Det går inte att ångra.",
    CREATE_RESET_LINK: "Länken visas en gång. Ge den till kontots ägare; den gäller i en timme och kan användas en gång.",
    VERIFY_EMAIL: "Gör det bara om du vet att adressen är personens egen och att personen själv har valt kontots lösenord (till exempel om mejlet aldrig kommer fram). Behörigheter som andra gett adressen gäller sedan direkt. Lösenordet ändras inte; är du osäker, skapa en återställningslänk i stället.",
    SET_ACCOUNT_LIMITS: "Gränserna gäller bara det här kontot. Lämna ett fält tomt för att kontot ska följa förvalet. En sänkt gräns tar inte bort något; kontot kan bara inte spara mer förrän det ligger under gränsen.",
    SET_INSTALLATION_LIMITS: "Mellanlagret är kopian på serverns disk av det som ligger i förrådet; blir det fullt tas det som använts minst nyligen bort (det finns kvar i förrådet). Tävlingars och träningars kartor spikas fast från dagen före till dagen efter och räknas utanför taket, med en egen gräns som bara varnar. Totalgränsen gäller all kartlagring på installationen (0 = ingen gräns). Lämna ett fält tomt för förvalet.",
    MIGRATE_MAP_CONTENT_NOW: "Ett varv av flytten startar inom en minut, utan att vänta på natten: kartinnehåll i databasen laddas upp till förrådet och kontrolleras, högst den vanliga mängden per varv. Delarna i databasen ligger kvar ett dygn. På en tävlingsdag flyttas ingenting.",
    SET_CLUB_LIMITS: "Gränsen gäller klubbarkivet: allt som klubbens ledare och administratörer lägger där, också den automatiska arkiveringen av klara träningar. Lämna fältet tomt för förvalet. En sänkt gräns tar inte bort något; klubben kan bara inte lägga in mer förrän den ligger under gränsen."
  },
  ownedEvents: (count: number) => count === 1 ? "Kontot äger 1 tävling, som också tas bort." : `Kontot äger ${count} tävlingar, som också tas bort.`,
  limits: "Lagring och laserrutor",
  limitsHelp: (usedMb: number, limitMb: number | null, defaultMb: number | null, defaultTiles: number, defaultRegenerableMb: number) =>
    `Kartfiler: ${usedMb} MB${limitMb === null ? "" : ` av ${limitMb} MB`}. Förval per konto: ${defaultMb === null ? "ingen gräns" : `${defaultMb} MB`} lagring för eget material, ${defaultRegenerableMb} MB för återskapbart och ${defaultTiles} laserrutor i månaden. Listan visar konton som använt minst 70 % av en gräns och konton med egna gränser, de som ligger närmast gränsen först.`,
  limitsEmpty: "Inget konto är nära sin gräns och inget har egna gränser.",
  limitColumns: { storage: "Kartlagring", tiles: "Laserrutor i månaden", own: "Egna gränser" },
  storageUse: (usedMb: number, limitMb: number | null, percent: number | null) =>
    limitMb === null ? `${usedMb} MB (ingen gräns)` : `${usedMb} av ${limitMb} MB (${percent} %)`,
  /** ADR-0232: kartprojektens del av kontots kartlagring. */
  projectPart: (mb: number) => `varav kartprojekt ${mb} MB`,
  tilesUse: (used: number, limit: number) => `${used} av ${limit}`,
  ownLimits: (mapQuotaMb: number | null, tiles: number | null, regenerableMb: number | null = null) =>
    mapQuotaMb === null && tiles === null && regenerableMb === null ? "Förval" : [mapQuotaMb === null ? null : `${mapQuotaMb} MB`,
      regenerableMb === null ? null : `${regenerableMb} MB återskapbart`, tiles === null ? null : `${tiles} rutor`].filter(Boolean).join(", "),
  showStorage: "Visa lagring",
  storageOf: (email: string) => `Lagring för ${email}`,
  nearLimit: "Nära gränsen",
  overLimit: "Över gränsen",
  mapQuotaField: (defaultMb: number | null) => `Kartlagring i MB (tomt = förvalet${defaultMb === null ? ", ingen gräns" : ` ${defaultMb}`})`,
  geoTilesField: (defaultTiles: number) => `Laserrutor per månad (tomt = förvalet ${defaultTiles})`,
  regenerableQuotaField: (defaultMb: number) => `Återskapbart i MB, till exempel laserkörningar och hämtade underlag (tomt = förvalet ${defaultMb})`,
  cacheMaxField: (defaultMb: number) => `Mellanlagrets tak i MB (tomt = förvalet ${defaultMb})`,
  pinMaxField: (defaultMb: number) => `Gräns för fastspikade tävlingskartor i MB (tomt = förvalet ${defaultMb})`,
  idleDaysField: (defaultDays: number) => `Återskapbart underlag tas bort ur förrådet efter så många dagar orört (tomt = förvalet ${defaultDays}, 0 = aldrig)`,
  totalQuotaField: (defaultMb: number | null) => `Total kartlagring i MB, 0 = ingen gräns (tomt = förvalet${defaultMb === null ? ", ingen gräns" : ` ${defaultMb}`})`,
  /** PLAN.md steg M7: klubbarnas lagring. */
  clubs: {
    title: "Klubbar",
    help: (defaultMb: number) => `Klubbarkivet räknas mot klubben, inte mot den som laddade upp (förval ${defaultMb} MB per klubb). Totalgränsen ovan gäller konton och klubbar tillsammans. Närmast gränsen först.`,
    empty: "Inga klubbar ännu.",
    columns: { club: "Klubb", storage: "Lagring", own: "Egen gräns" },
    own: (mb: number | null) => mb === null ? "Förval" : `${mb} MB`,
    field: (defaultMb: number) => `Klubbens lagring i MB (tomt = förvalet ${defaultMb})`
  },
  installation: {
    title: "Installationen",
    label: "Installationen",
    store: "Förrådet",
    storeMode: { off: "Av: kartinnehållet sparas i databasen", on: "På: nytt kartinnehåll sparas i objektlagringen",
      incomplete: "Påslaget men inte i bruk (uppgifterna till objektlagringen eller mellanlagret saknas; se loggen)" },
    cache: "Mellanlagret",
    cacheUse: (usedMb: number | null, capMb: number, files: number | null, isDefault: boolean) =>
      `${usedMb === null ? "okänt" : `${usedMb} MB`} av ${capMb} MB${isDefault ? " (förval)" : ""}${files === null ? "" : `, ${files} filer`}`,
    fetches: "Hämtningar ur förrådet",
    fetchesUse: (today: number, todayMb: number, yesterday: number) => `${today} i dag (${todayMb} MB), ${yesterday} i går`,
    pinned: "Fastspikat för tävlingar",
    pinnedUse: (count: number, mb: number, limitMb: number, isDefault: boolean) =>
      `${count} innehåll, ${mb} MB (gräns ${limitMb} MB${isDefault ? ", förval" : ""}); kartor till tävlingar och träningar från dagen före till dagen efter, utanför taket`,
    pinnedUnknown: "Okänt (mellanlagret går inte att läsa här)",
    pinnedMissing: (count: number, mb: number) => `${count} av de fastspikade (${mb} MB) saknas i mellanlagret. De hämtas var 5:e minut; står det kvar, se loggen ("Fastspikningen").`,
    pinnedMissingToday: (count: number, mb: number) => `En tävling i dag saknar ${count} kartinnehåll (${mb} MB) i mellanlagret. Det läses då ur förrådet över nätet. Se loggen ("Fastspikningen") och kontrollera anslutningen till objektlagringen.`,
    pinnedOverLimit: (mb: number, limitMb: number) => `Det fastspikade (${mb} MB) är över gränsen ${limitMb} MB. Allt spikas ändå (tävlingen går först); höj gränsen eller se till att disken räcker.`,
    total: "Total kartlagring",
    /** ADR-0232: nödbromsen på disken. */
    brake: "Nödbromsen på disken",
    brakeUse: (engaged: boolean, usedPercent: number | null, limitPercent: number | null, releasePercent: number | null) => limitPercent === null
      ? "Avstängd (OTID_DISK_BRAKE_PERCENT=off)"
      : `${engaged ? "PÅ" : "Av"}: disken ${usedPercent === null ? "okänd" : `${String(usedPercent).replace(".", ",")} %`} full; slår till vid ${limitPercent} %, släpper under ${releasePercent} %`,
    brakeOn: (since: string) => `Nödbromsen är på sedan ${since}: nya kartprojekt, grundkartor, importer, kartuppladdningar och stora förslag nekas. Tävlingar, synk och inloggning fungerar. Frigör disk (docs/drift.md).`,
    idle: "Återskapbart orört",
    idleUse: (days: number, isDefault: boolean) => days === 0 ? "Tas aldrig bort för att det är orört"
      : `Tas bort ur förrådet efter ${days} dagar orört${isDefault ? " (förvalet)" : ""}; laserkörningar och hämtade bilder skapas igen ur sitt recept`,
    totalUse: (usedMb: number, limitMb: number | null, isDefault: boolean) =>
      `${usedMb} MB${limitMb === null ? " (ingen gräns)" : ` av ${limitMb} MB`}${isDefault ? " (förval)" : ""}`,
    change: "Ändra installationens gränser",
    migration: "Flytten till förrådet",
    migrationUse: (dbCount: number, dbMb: number, storeCount: number, storeMb: number, pendingCount: number, pendingMb: number) =>
      `Kvar i databasen: ${dbCount} innehåll (${dbMb} MB). I förrådet: ${storeCount} (${storeMb} MB). Väntar på frist: ${pendingCount} (${pendingMb} MB).`,
    migrationWindow: (window: string) => `Nattetid kl. ${window} svensk tid, inte på tävlingsdygn.`,
    migrationOff: "Avstängd på servern, eller förrådet är inte i bruk.",
    migrationLast: (at: string, moved: number, movedMb: number, freed: number, failed: number) =>
      `Senaste varvet ${at}: ${moved} flyttade (${movedMb} MB), delarna borttagna för ${freed}, ${failed} fel.`,
    migrationStopped: { RACE_DAY: "Stoppat: tävlingsdygn.", WINDOW: "Stoppat: nattfönstret slutade.", BUDGET: "Mängden per varv är nådd; nästa varv fortsätter.",
      BUSY: "En annan flytt pågick." },
    migrationRequested: "«Flytta nu» är beställt och startar inom en minut.",
    migrationRaceDay: "Tävlingsdygn i dag: ingenting flyttas förrän i morgon.",
    migrationDone: "Allt är flyttat. När fristen gått ut kan databasens utrymme frigöras (docs/drift.md, Efter flytten).",
    migrateNow: "Flytta nu"
  },
  target: "Gäller",
  reason: "Skäl (loggas)",
  confirmName: (name: string) => `Skriv tävlingens namn, ${name}, för att bekräfta`,
  confirmEmail: (email: string) => `Skriv kontots e-postadress, ${email}, för att bekräfta`,
  perform: "Utför",
  cancel: "Avbryt",
  working: "Utför …",
  done: (label: string) => `Klart: ${label}.`,
  mismatch: "Bekräftelsen stämmer inte. Skriv namnet eller adressen exakt.",
  notFound: "Finns inte längre. Listan har uppdaterats.",
  ownAccount: "Ditt eget konto ändrar du under Mitt konto.",
  alreadyVerified: "Adressen är redan bekräftad. Listan har uppdaterats.",
  resetTitle: "Återställningslänk",
  resetHelp: (time: string) => `Gäller till ${time}, en gång. Den visas bara nu.`,
  copy: "Kopiera länken",
  copied: "Länken är kopierad.",
  copyFailed: "Kunde inte kopiera. Markera länken och kopiera den.",
  closeLink: "Stäng",
  log: "Logg",
  logHelp: "Senaste åtgärderna, nyast först. Loggen kan inte ändras.",
  logEmpty: "Inga åtgärder ännu.",
  logColumns: { when: "När", who: "Vem", what: "Vad", target: "Mot", reason: "Skäl" },
  /** Ägaren 2026-12-01: laserkörningarna. */
  geo: {
    title: "Laserkörningar",
    help: "Vilka som kör laser just nu, varje kontos månad och de senaste körningarna. Rutorna räknas som mot kontots månadsgräns.",
    raceBlock: (clock: string) => `En tävling pågår i O-Tid. Laserkörningen startar automatiskt ca ${clock}. Inga jobb lämnas ut och ingen ny geo-server startas förrän då. Spärren kan stängas av på servern; se driftmanualen.`,
    refresh: "Uppdatera",
    updated: (time: string) => `Hämtat ${time}.`,
    loading: "Hämtar körningarna …",
    failed: "Körningarna kunde inte hämtas.",
    activeTitle: "Just nu",
    activeEmpty: "Inga körningar pågår eller väntar.",
    serversTitle: "Geo-servrar",
    serversEmpty: "Ingen geo-server är igång.",
    server: (name: string, type: string, status: string) => `${name} (${type}) – ${status}`,
    serverStatus: { STARTING: "startar", READY: "igång" } as Record<string, string>,
    lastJob: (time: string) => `senaste körning ${time}`,
    monthTitle: "Den här månaden per konto",
    monthEmpty: "Inga körningar den här månaden.",
    recentTitle: "Senaste körningarna",
    recentEmpty: "Inga körningar ännu.",
    removedAccount: "borttaget konto",
    columns: { when: "Skapad", account: "Konto", project: "Kartprojekt", run: "Körning", status: "Status", tiles: "Rutor", time: "Körtid",
      server: "Server", jobs: "Körningar", failed: "Misslyckade", minutes: "Körtid", last: "Senast" },
    status: { QUEUED: "Väntar", RUNNING: "Pågår", DONE: "Klar", FAILED: "Misslyckad", CANCELLED: "Avbruten" } as Record<string, string>,
    kind: { PULLAUTIN: "Laser", DWG: "DXF" } as Record<string, string>,
    minutes: (value: number) => value < 1 ? "under 1 min" : value < 60 ? `${value} min` : `${Math.floor(value / 60)} h ${value % 60} min`
  }
} as const;
