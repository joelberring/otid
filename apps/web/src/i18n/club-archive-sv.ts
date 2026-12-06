import type { ClubAddedBy } from "@o-tid/contracts";
import { nameList, plural } from "./plural";

/** ADR-0194: klubben och klubbarkivet. */
const mb = (bytes: number) => bytes > 0 && bytes < 100 * 1024
  ? `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("sv-SE")} kB`
  : `${(bytes / 1024 / 1024).toLocaleString("sv-SE", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;

export const clubArchiveSv = {
  mb,
  title: "Klubbarkiv",
  myClubs: {
    title: "Mina klubbar",
    hint: "Klubbens arkiv med kartor och banor från tidigare träningar, för att använda dem igen. Bara för inbjudna.",
    empty: "Du är inte med i någon klubb än.",
    create: "Ny klubbyta",
    name: "Klubbens namn",
    namePlaceholder: "t.ex. OK Älvsjö-Örby",
    nameMissing: "Skriv klubbens namn.",
    nameTooLong: (max: number) => `Namnet får vara högst ${max} tecken.`,
    nameTaken: "Du har redan en klubb med det namnet. Öppna den i listan ovan eller välj ett annat namn.",
    createButton: "Skapa klubben",
    open: "Öppna arkivet",
    entries: (count: number) => plural(count, "träning", "träningar"),
    failed: "Klubben kunde inte skapas. Försök igen."
  },
  /** ADR-0209 beslut C: Medlem (bekräftad eller inbjuden), Ledare, Administratör och Ägare. */
  roles: { OWNER: "Ägare", ADMIN: "Administratör", LEADER: "Ledare", READER: "Medlem" } as const,
  roleHelp: {
    OWNER: "allt, också ägarna",
    ADMIN: "allt i klubbytan: ändrar arkivet, bjuder in, bekräftar och importerar",
    LEADER: "ser träningsarkivet och använder kartbanken (kartfiler, Använd igen)",
    READER: "ser det som klubben låter medlemmar se under Vem ser vad"
  } as const,
  tabs: { trainings: "Träningar", news: "Nyheter", planning: "Planering", maps: "Kartor", members: "Medlemmar", devices: "Enheter", club: "Klubben", import: "Import" },
  back: "Mitt O-Tid",
  backToArchive: "Klubbarkivet",
  loading: "Hämtar arkivet …",
  loadFailed: "Arkivet kunde inte hämtas. Är du inloggad och med i klubben?",
  usage: (bytes: number, maps: number, versions: number, entries: number) =>
    `${mb(bytes)} · ${plural(maps, "karta", "kartor")} (${plural(versions, "version", "versioner")}) · ${plural(entries, "träning", "träningar")}`,
  /** Steg F2: raden under klubbens namn, utan megabyte (lagringen står under Klubben). */
  usageShort: (maps: number, entries: number) => `${plural(entries, "träning", "träningar")} · ${plural(maps, "karta", "kartor")}`,
  filters: {
    search: "Sök",
    searchPlaceholder: (total: number) => `Sök bland ${plural(total, "träning", "träningar")}`,
    more: (active: number) => active > 0 ? `Fler filter (${active})` : "Fler filter",
    phone: (active: number) => active > 0 ? `Filter (${active})` : "Filter",
    year: "År",
    map: "Karta",
    tag: "Egna ord",
    leader: "Ledare",
    addedBy: "Inlagd av",
    status: "Visa",
    all: "Alla",
    clear: "Rensa",
    count: (shown: number, total: number) => shown === total ? `${total} träningar` : `${shown} av ${total} träningar`,
    none: "Inga träningar matchar."
  },
  /** Ägaren 2026-11-17: vem som lade in träningen och hur. */
  added: {
    label: "Inlagd",
    full: (added: ClubAddedBy) => `${added.at.slice(0, 10)} av ${added.name || "borttaget konto"}${added.via === "RACE"
      ? ", från en tävling eller träning" : added.via === "IMPORT" ? ", genom import" : ""}`
  },
  status: {
    COMPLETE: "Karta och banor",
    COURSES_ONLY: "Banor, kartan från annan träning",
    MAP_MISSING: "Karta saknas",
    MAP_ONLY: "Bara karta"
  } as const,
  empty: {
    title: "Arkivet är tomt",
    admin: "Importera klubbens träningar från din dator under Import, eller ladda upp en karta under Kartor.",
    reader: "Ingen har importerat något än."
  },
  entry: {
    map: "Karta",
    files: "Filer",
    mapBankClosed: "Kartfilerna och Använd igen är för klubbens ledare och administratörer (klubbens val under Vem ser vad).",
    fromRace: "Från tävlingen",
    readOnlyHint: "Arkivet visar träningen som den gjordes. Vill du ändra banorna: Använd i ny träning – då öppnas en kopia i banläggningen.",
    courses: "Banor",
    noCourses: "Inga banfiler i den här träningen.",
    courseCount: (count: number) => plural(count, "bana", "banor"),
    controls: (count: number) => `${count} kontroller`,
    length: (meters: number) => `${(meters / 1000).toLocaleString("sv-SE", { maximumFractionDigits: 1 })} km`,
    mapVersion: "Kartversion",
    madeWith: "Gjord på",
    latest: "senaste versionen",
    olderVersion: "äldre version",
    resolution: {
      FOLDER: "kartan låg i samma mapp",
      NAME: "kartan hittad i en annan träning",
      MANUAL: "kartan vald för hand",
      MISSING: "karta saknas",
      NONE: "filen säger ingen karta"
    } as const,
    /** Användartestet 2026-11-12 (B): en träning som lagts i arkivet från en tävling har tävlingens karta. */
    resolutionFromRace: "kartan var tävlingens",
    chooseMap: "Välj karta",
    noMap: "Ingen karta",
    saveMap: "Spara kartan",
    download: "Ladda ner original",
    showOnMap: "Visa på kartan",
    usedHere: "används i träningen",
    downloadMap: "Ladda ner kartfilen",
    source: "Källa",
    leader: "Ledare",
    notes: "Anteckning",
    date: "Datum",
    place: "Plats",
    titleField: "Rubrik",
    edit: "Ändra",
    save: "Spara",
    cancel: "Avbryt",
    saved: "Sparat.",
    remove: "Ta bort ur arkivet",
    removeConfirm: "Ta bort träningen ur arkivet? Banfilerna tas bort med den; kartorna står kvar.",
    removed: "Träningen är borttagen.",
    preview: "Banan på kartan",
    previewLoading: "Ritar kartan …",
    previewFailed: "Kartan kunde inte ritas här. Ladda ner originalet och öppna det i OCAD eller Mapper.",
    previewNoMap: "Banfilen har ingen karta i arkivet.",
    allControls: "Alla kontroller",
    rights: "Kartans rättigheter",
    problem: "Filen kunde inte läsas helt:",
    fileWithoutCourses: "Filen har inga banor med start och mål, så det finns ingen bana att visa. Träningen kan vara ett rutnät (bingo eller Sänka skepp), som inte har någon bana."
  },
  rights: {
    CLUB: "Klubbens egen karta",
    EXTERNAL: "Extern karta",
    owner: "Ägare",
    agreement: "Avtal",
    validUntil: "Gäller till",
    contact: "Kontakt",
    trainingOnly: "Bara träning",
    feePerPrint: "Avgift per utskrift",
    noPublicDisplay: "Inte publik visning",
    none: "Inga särskilda villkor angivna."
  },
  reuse: {
    open: "Använd i ny träning",
    title: "Använd träningen igen",
    help: "En ny träning med kartan och banorna. Arkivet ändras inte.",
    eventName: "Namn",
    date: "Datum",
    target: "Var",
    own: "Ny träning (Mitt O-Tid)",
    plan: "Till terminsplanen",
    planHelp: "Välj en kommande vecka utan träning: kopian kopplas dit och får veckans rubrik, datum och grupp.",
    planNone: "Ingen (bara en ny träning)",
    planFailed: "Träningen skapades men kunde inte kopplas till planen. Koppla den från veckan i planeringen.",
    group: (name: string) => `I gruppen ${name}`,
    courseFile: "Banfil",
    courseFileHelp: "Filerna har olika banor. Välj den banläggning som ska användas.",
    courseFileLabel: (fileName: string, courses: readonly string[]) => courses.length > 0 ? `${fileName} (${nameList(courses)})` : fileName,
    mapVersion: "Kartversion",
    latestDefault: "Senaste versionen är förvald.",
    versionLabel: (fileName: string, date: string | null, latest: boolean) => `${date ?? "utan datum"} – ${fileName}${latest ? " (senaste)" : ""}`,
    start: "Skapa träningen",
    working: {
      race: "Skapar träningen …",
      group: "Lägger den i gruppen …",
      reading: "Läser kartfilen …",
      drawing: "Ritar kartan …",
      map: "Sparar kartan …",
      courses: "Läser in banorna …",
      transfer: "För över banorna till tidtagningen …"
    },
    /** Beskedet i banläggningen efter Använd igen (användartestet 2026-11-12, punkt A). */
    notes: {
      organiser: (club: string) => `Träningen hör till ${club} (Inställningar → Klubben och klubbarkivet).`,
      organiserFailed: "Arrangörsklubben kunde inte sättas; välj den under Inställningar → Klubben och klubbarkivet.",
      transferred: (courses: readonly string[], classes: readonly string[]) => courses.length === 0
        ? "Banorna fanns redan i tidtagningen."
        : `Banorna ${nameList(courses)} är överförda till tidtagningen${classes.length > 0
          ? `, med ${classes.length === 1 ? "klassen" : "klasserna"} ${nameList(classes)}` : ""}.`,
      transferFailed: "Banorna finns i banläggningen men kunde inte föras över till tidtagningen. Välj Fil → Överför till tävlingen."
    },
    done: "Klart! Öppnar banläggningen …",
    failed: {
      race: "Träningen kunde inte skapas.",
      group: "Träningen skapades men kunde inte läggas i gruppen. Lägg den i gruppen från träningens sida.",
      map: "Träningen skapades men kartan kunde inte sparas. Ladda upp kartfilen på träningens sida.",
      mapTooLarge: "Träningen skapades, men kartfilen är större än 75 MB och kan inte bli tävlingens karta än. Banorna finns där.",
      courses: "Träningen och kartan skapades men banorna kunde inte läsas in. Läs in banfilen i banläggningen.",
      /** Banfilen (IOF XML) lästes in i träningen men kunde inte bli banläggning (t.ex. kontroller utan läge på kartan). */
      courseSetting: "Träningen, kartan och banorna skapades, men banorna kunde inte läggas på kartan i banläggningen."
    },
    openRace: "Öppna träningen"
  },
  align: {
    title: "Flytta banorna till senaste kartversionen",
    SAME: "Kartversionerna har samma georeferens. Kontrollerna behåller sina lägen.",
    GEOREFERENCED: "Kartversionerna har olika georeferens i samma koordinatsystem. Kontrollerna flyttas via koordinaterna så att de hamnar på samma plats i terrängen.",
    MANUAL: {
      NO_GEOREFERENCE: "En av kartversionerna saknar georeferens, så O-Tid kan inte se om kartan har flyttats. Kontrollera banan på den nya kartan och justera vid behov.",
      UNKNOWN_CRS: "Minst en av kartversionerna har ett okänt koordinatsystem, så O-Tid kan inte se om kartan har flyttats. Kontrollera banan på den nya kartan och justera vid behov.",
      DIFFERENT_CRS: "Kartversionerna har olika koordinatsystem. Kontrollera banan på den nya kartan och justera vid behov."
    } as const,
    outside: "Några kontroller hamnar utanför den nya kartan.",
    extentChanged: "Kartans yta har ändrats mellan versionerna.",
    offset: (dx: number, dy: number) => `Förskjutning ${dx.toLocaleString("sv-SE")} mm öster, ${dy.toLocaleString("sv-SE")} mm norr`,
    nudge: { up: "Norr", down: "Söder", left: "Väster", right: "Öster", reset: "Nollställ" },
    step: "Steg",
    accept: "Banorna ligger rätt",
    preview: "Banan på den nya kartversionen",
    checking: "Jämför kartversionerna …",
    courseDataNote: "CourseData-filer flyttas inte; kontrollernas lägen följer filen."
  },
  maps: {
    title: "Kartor",
    help: "En karta är ett område med versioner. Gamla träningar visar versionen de gjordes på; Använd igen väljer den senaste.",
    empty: "Inga kartor än.",
    versions: (count: number) => plural(count, "version", "versioner"),
    trainings: (count: number) => plural(count, "träning", "träningar"),
    latest: "senaste",
    rename: "Namn och rättigheter",
    move: "Flytta versionen till …",
    moveNew: "Ny karta …",
    newMapName: "Den nya kartans namn",
    moveButton: "Flytta",
    upload: "Ladda upp ny version",
    uploadNew: "Ny karta",
    uploadHelp: "OCAD (.ocd) eller Mapper (.omap, .xmap), högst 75 MB. Den nya versionen blir den senaste.",
    file: "Kartfil",
    versionDate: "Versionens datum",
    note: "Anteckning",
    mapName: "Kartans namn",
    uploadButton: "Ladda upp",
    uploading: "Laddar upp …",
    uploaded: "Den nya versionen är sparad.",
    duplicate: "Den filen finns redan i arkivet.",
    tooLarge: "Kartfilen är större än 75 MB.",
    invalid: "Filen ser inte ut som en OCAD- eller Mapper-karta.",
    quota: (used: number, limit: number) => `Klubbens lagring är full (${used} av ${limit} MB). Ta bort gamla kartor ur klubbarkivet eller be superadmin höja klubbens gräns.`,
    toGroup: "Lägg i gruppens kartbibliotek",
    toGroupHelp: "Senaste versionen ritas och läggs i gruppens kartbibliotek med kartans rättigheter. Finns kartan redan där byts den mot den senaste versionen.",
    toGroupButton: (name: string) => `Lägg i ${name}`,
    toGroupDone: (updated: boolean) => updated ? "Gruppens karta är uppdaterad till den senaste versionen." : "Kartan finns nu i gruppens kartbibliotek.",
  },
  members: {
    /** Användartestet 2026-11-12 (F): rollerna i klubbytan, skilda från klubbens bekräftade medlemmar under Klubben. */
    title: "Behörigheter i klubbytan",
    help: "Vem som är medlem, ledare, administratör eller ägare här i klubbytan. Klubbens medlemmar enligt Eventor och de som bekräftats för hand står under Klubben. Bjud in med en eller flera e-postadresser. Med e-post på servern får varje person ett mejl med en länk. Personen blir medlem när hen loggar in med adressen och har bekräftat den.",
    readerHelp: "Medlemslistan visas för klubbens ägare och administratörer. Här står din egen roll.",
    invite: "Bjud in",
    email: "E-postadress",
    role: "Roll",
    inviteButton: "Bjud in",
    invited: "Inbjudan är sparad. Den gäller när personen loggar in med adressen.",
    pending: "väntar på inloggning",
    remove: "Ta bort",
    removeConfirm: (who: string) => `Ta bort ${who} ur klubben?`,
    exists: "Adressen finns redan i listan.",
    lastOwner: "Klubben måste ha minst en ägare.",
    changeRole: "Ändra roll",
    you: "du"
  },
  importer: {
    help: "Importen körs på din dator och skickar kartfilerna och banfilerna direkt till den här servern. PDF, Word, Excel, bilder och annat läses aldrig och skickas aldrig.",
    usageTitle: "Arkivets storlek",
    quota: (used: number, limit: number | null) => limit === null ? `Klubbens lagring: ${mb(used)} (ingen gräns).`
      : `Klubbens lagring: ${mb(used)} av ${mb(limit)}. Allt i klubbarkivet räknas mot klubben, inte mot den som laddar upp.`,
    step1: "1. Hämta O-Tid till datorn (git clone) och kör pnpm install en gång.",
    step2: "2. Provkör: inget skickas, rapporten visar vad som skulle importeras.",
    step3: "3. Skapa en importnyckel här och kör importen. Nyckeln gäller i 12 timmar och visas bara en gång.",
    step4: "4. Gick något fel? Kör samma kommando igen; det som redan finns hoppas över.",
    tokenPrompt: "Kommandot frågar efter importnyckeln; klistra in den (den syns inte när du klistrar). Nyckeln hör till den här klubben, så klubben behöver inte anges.",
    createToken: "Skapa importnyckel",
    tokenShown: "Importnyckeln (kopiera den nu, den visas inte igen):",
    copy: "Kopiera",
    copied: "Kopierad.",
    tokens: "Importnycklar",
    tokenState: (created: string, expires: string, revoked: boolean, used: string | null) =>
      `${created} · ${revoked ? "återkallad" : `gäller till ${expires}`}${used ? ` · senast använd ${used}` : ""}`,
    revoke: "Återkalla",
    leaders: "Ledarnas namn i [hakparenteser] är personuppgifter. Lägg till flaggan nedan om de inte ska med:",
    leadersFlag: "--utan-ledare"
  },
  errors: {
    session: "Du är inte inloggad längre. Logga in igen.",
    invalid: "Något i formuläret är fel.",
    notFound: "Det här finns inte, eller så är kontot du är inloggad med inte medlem i klubben. Be klubbens ägare eller en administratör lägga till dig.",
    forbidden: "Din roll i klubben räcker inte till det. Klubbens ägare eller en administratör kan ge dig en högre roll under Medlemmar.",
    conflict: "Det gick inte: något har ändrats eller finns redan.",
    paused: "Servern eller ditt lagringsutrymme är nästan fullt just nu, så nya kartor och stora importer är pausade. Det du redan har fungerar som vanligt.",
    generic: (status: number) => `Det gick inte (fel ${status}). Försök igen.`
  }
} as const;
