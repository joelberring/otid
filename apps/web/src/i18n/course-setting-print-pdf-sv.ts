import { plural } from "./plural";

/** Högst sex namn, sedan "och N till". */
export const nameList = (names: readonly string[], more = (count: number) => `och ${count} till`) => names.length === 0 ? ""
  : `: ${names.length <= 6 ? names.join(", ") : `${names.slice(0, 6).join(", ")} ${more(names.length - 6)}`}`;

/** Steg 65 (ADR-0184): PDF för tryck i förhandsvisningen. */
export const printPdfSv = {
  heading: "PDF för tryck",
  help: "PDF:en skrivs på servern när tävlingen inte behöver datorn (låg prioritet) och har kartan som vektorer, kartans dekorfärger och banan i egen dekorfärg med övertryck. Kontorsskrivaren får CMYK utan dekorfärger, och lila syns genom kartans färger över banan så att den ser ut som trycket.",
  honesty: "PDF/X och ICC-profiler stöds inte ännu (de är inte verifierade). Gör alltid ett provtryck hos tryckeriet innan PDF:en används skarpt.",
  mapColors: "Kartans färger i PDF:en för tryck",
  mapSpots: "Dekorfärger som i kartfilen",
  mapProcess: "CMYK (kartfärgernas egna värden)",
  press: "Skapa PDF för tryckeriet",
  office: "Skapa PDF för kontorsskrivare",
  officeLighten: "Ljusa upp grönt och gult för kontorsskrivare (+30 % / +15 %)",
  overprintViewer: "Övertrycket syns i Acrobat med ”Simulera övertryck”; Förhandsvisning på Mac visar lila heltäckande.",
  preflight: "Förhandskontroll för PDF:en",
  preflightOk: "inga hinder",
  preflightBlocked: "stoppar",
  noFindings: "Profilens regler stämmer med kartan.",
  noColors: "Kartfilen är inte läst: förhandskontrollen görs i servern.",
  confirm: "Bekräfta",
  processOnly: (name: string) => `${name} vill ha CMYK: kartan och banan skrivs som processfärger (inga dekorfärger).`,
  unconfirmed: (count: number, names: readonly string[] = []) => `${plural(count, "färg saknar", "färger saknar")} BL-rad och skrivs som i kartfilen${nameList(names)}.`,
  allConfirmed: "Alla kartans färger har en BL-rad eller filens värde.",
  toProposal: "Till färgerna",
  confirmWarnings: "Jag har läst varningarna och vill skapa PDF:en ändå",
  blocked: "Förhandskontrollen stoppar PDF:en för tryck. Rätta profilen eller bekräfta färgerna ovan.",
  runnerBlocked: "Rätta kontrollen av löparna först.",
  variantDiffers: "Banläggningen och tävlingen har olika kontroller för en variant. Kör «Överför till tävlingen» först.",
  creating: "Lägger jobbet i kön …",
  created: "Jobbet ligger i kön. PDF:en syns här när den är klar.",
  failed: "Jobbet kunde inte skapas.",
  jobs: "PDF:er",
  noJobs: "Inga PDF:er än.",
  keep: (days: number, maxMb: number) => `Klara PDF:er sparas i ${days} dagar (högst ${maxMb} MB per PDF) och är bara synliga för tävlingens administratörer.`,
  status: {
    QUEUED: (position: number | null) => position ? `I kön (plats ${position})` : "I kön",
    RUNNING: () => "Skrivs …",
    DONE: () => "Klar",
    FAILED: () => "Misslyckades",
    EXPIRED: () => "Rensad"
  },
  size: (pages: number | null, bytes: number | null) => [pages !== null ? `${pages} sid${pages === 1 ? "a" : "or"}` : "",
    bytes === null ? "" : bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} kB` : `${(bytes / 1e6).toFixed(1).replace(".", ",")} MB`].filter(Boolean).join(", "),
  plates: (plates: readonly string[], overprint: boolean) => plates.length > 0
    ? `Dekorfärger: ${plates.join(", ")}${overprint ? "; övertryck" : ""}` : `CMYK utan dekorfärger${overprint ? "; övertryck" : ""}`,
  notes: "Att känna till",
  download: "Ladda ned",
  remove: "Ta bort",
  version: (version: number) => `banläggningen version ${version}`
} as const;
