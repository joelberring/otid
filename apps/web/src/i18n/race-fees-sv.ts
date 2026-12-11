import { plural } from "./plural";

/**
 * Avgifter till resultatfilen (fel efter Stockholm by Night 2026-12-09): Eventor fakturerar klubbarna efter avgifterna i den
 * uppladdade resultatfilen. Inställningar → Anmälningsstopp och betalning, och Resultat → Efterarbete.
 */
const kr = (minor: number) => `${(minor / 100).toLocaleString("sv-SE", { minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  maximumFractionDigits: 2 })} kr`;

export const raceFeesSv = {
  money: kr,
  settingsTitle: "Avgifter för anmälningar i O-Tid",
  settingsHelp: "Anmälningar från Eventor har Eventors avgifter. Den som anmäls i O-Tid (efteranmälan, direktanmälan, självregistrering, " +
    "ny ur okänd bricka) får klassens avgift här. Lämna beloppet tomt för förvalet: klassens förhöjda avgift för efteranmälda " +
    "i Eventor, annars den vanligaste ordinarie avgiften i klassen plus påslaget.",
  surcharge: "Påslag för efteranmälan (hela tävlingen)",
  surchargeHelp: "Läggs på förvalet som en egen efteranmälningsavgift. 0 = inget påslag.",
  rental: "Avgift per hyrbricka",
  rentalHelp: "När O-Tid vet att brickan är hyrd och anmälan inte redan har en hyrbricka från Eventor. 0 = ingen avgift.",
  classHeaders: { className: "Klass", base: "Förval", own: "Eget belopp", applies: "Gäller" },
  baseFrom: { ENTRIES: "vanligast i klassen", CLASS_FILE: "klassens avgift i filen", RACE: "vanligast i tävlingen" },
  noBase: "ingen avgift från Eventor",
  ownPlaceholder: "förval",
  save: "Spara avgifterna",
  saved: "Avgifterna är sparade.",
  invalidAmount: "Skriv beloppet i kronor, till exempel 120 eller 70,50.",
  loading: "Hämtar avgifterna …",
  failed: "Avgifterna kunde inte hämtas eller sparas. Försök igen.",
  overview: {
    title: "Avgifter till Eventor",
    help: "Eventor fakturerar klubbarna efter avgifterna i resultatfilen som laddas upp, och tar inte hänsyn till ändringar i Eventors " +
      "fakturamodul efteråt. Kontrollera summorna här innan du laddar upp resultatfilen. Bara de som finns i resultatfilen (med resultat, " +
      "också Ej start) faktureras.",
    settingsHint: "Avgiften för anmälningar i O-Tid, påslag och hyrbricka ställs in under Inställningar → Anmälningsstopp och betalning.",
    fetchTitle: "Hämta avgifterna i efterhand",
    fetchHelp: "För en tävling som lästes in innan O-Tid sparade avgifter. Bara avgifterna ändras; inga deltagare läggs till eller ändras, " +
      "och det går att göra igen.",
    fromStored: "Hämta avgifter ur sparade Eventor-filer",
    storedCount: (count: number) => count === 0 ? "Tävlingen har inga sparade anmälningslistor; avgifterna från en Eventor-uppdatering " +
      "efter i dag hämtas ändå." : `${plural(count, "sparad anmälningslista", "sparade anmälningslistor")}.`,
    fromEventor: "Hämta avgifter från Eventor",
    fileLabel: "Läs in avgifter ur Eventors anmälningslista (IOF XML 3.0)",
    fileHelp: "I Eventor: Tävlingsadministration → Anmälningar → Exportera, IOF XML 3.0.",
    readFile: "Läs in avgifterna",
    chooseFile: "Välj en fil först.",
    invalidFile: "Filen gick inte att läsa.",
    applied: (matched: number, fees: number) => `${plural(fees, "avgift", "avgifter")} sparades för ${plural(matched, "anmälan", "anmälningar")}.`,
    noSourceFees: "Inga av källorna hade avgifter.",
    unmatched: (count: number, names: string) => `${plural(count, "anmälan", "anmälningar")} i källan finns inte i tävlingen: ${names}`,
    eventorProblem: "Eventor gick inte att nå med tävlingens nyckel och val. Se Inställningar → Eventor.",
    feesUnavailable: "Senaste Eventor-uppdateringen fick ingen avgiftslista från Eventor. Hämta avgifterna här eller läs in anmälningslistan.",
    missingSource: (count: number) => `${plural(count, "anmälan", "anmälningar")} från Eventor saknar Eventors avgift och har fått klassens förval. ` +
      "Hämta avgifterna nedan.",
    none: (count: number) => `${plural(count, "deltagare", "deltagare")} i resultatfilen har ingen avgift. Sätt klassens avgift under Inställningar.`,
    lateWithdrawals: (count: number) => `${plural(count, "återbud", "återbud")} (ska betala) finns inte i resultatfilen och faktureras inte av Eventor.`,
    clubHeaders: { club: "Klubb", count: "Antal", total: "Summa", paid: "Betalt på plats", left: "Att fakturera" },
    noClub: "(utan klubb)",
    total: "Totalt",
    empty: "Ingen i resultatfilen än. Deltagare kommer med när de har ett resultat (också Ej start).",
    perEntry: "Per deltagare",
    entryHeaders: { name: "Namn", club: "Klubb", className: "Klass", fees: "Avgifter", total: "Summa", paid: "Betalt", file: "I filen" },
    origin: { SOURCE: "", O_TID: "anmäld i O-Tid", MISSING_SOURCE: "förval (Eventors avgift saknas)", NONE: "ingen avgift" },
    inFile: "Ja",
    notInFile: "Nej",
    lateWithdrawal: "återbud",
    team: "lag",
    late: "efteranmälan",
    refresh: "Uppdatera"
  }
};
