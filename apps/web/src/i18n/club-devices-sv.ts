import { plural } from "./plural";

/** Ägaren 2026-11-08: klubbens enhetsregister (fliken Enheter i klubbarkivet). */
export const clubDevicesSv = {
  help: "Klubbens SPORTident-enheter. En enhet sparas här när den kontrolleras i klubben (Kontrollera enheter) eller läses ut under en tävling (Avläsning → Läs ut enheter) med klubben vald. "
    + "Batteriets ålder räknas från bytesdatumet som enheten anger; SPORTident räknar med 3–5 år för BSF8 och 4–7 år för BSF7.",
  none: "Inga enheter än. Läs ut en enhet under en tävling och välj klubben för att spara den här.",
  count: (count: number) => plural(count, "enhet", "enheter"),
  columns: { code: "Kod", serial: "Serienummer", model: "Modell", mode: "Läge", status: "Status", battery: "Batteri bytt", capacity: "Kapacitet (rått värde)",
    airPlus: "AIR+", active: "Aktiv tid", clock: "Klocka", backup: "Backup", read: "Senast kontrollerad", note: "Anteckning" },
  airPlus: (on: boolean | null) => on === null ? "–" : on ? "På" : "Av",
  batteryAge: (years: number) => years < 1 ? "under ett år" : `${years.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} år`,
  clock: (ms: number | null) => ms === null ? "–" : Math.abs(ms) < 2000 ? "stämde" : `${ms > 0 ? "+" : "−"}${Math.round(Math.abs(ms) / 1000)} s`,
  read: (date: string, by: string | null) => `${date}${by ? `, ${by}` : ""}`,
  noteLabel: (serial: number) => `Anteckning för ${serial}`,
  save: "Spara",
  remove: "Ta bort",
  removeConfirm: (serial: number) => `Ta bort enheten ${serial} ur registret?`,
  failed: "Det gick inte. Försök igen.",
  loading: "Hämtar enheterna …",
  // Ägaren 2026-12-05: sidan Kontrollera enheter, statusen, filtren och CSV-filen.
  check: "Kontrollera enheter (experimentell)",
  checkHelp: "Läs in klubbens enheter en i taget med en huvudstation: batteri, klocka, kod och läge, och ställ klockan.",
  statuses: { IN_USE: "I bruk", SPARE: "Reserv", BROKEN: "Trasig eller ska bytas" },
  statusLabel: (serial: number) => `Status för ${serial}`,
  attention: { battery: "Gammalt batteri", clock: "Klockan går fel", broken: "Trasig eller ska bytas" },
  needsAction: "Behöver åtgärd",
  search: "Sök kod eller serienummer",
  notCheckedSince: "Inte kontrollerade sedan",
  onlyNeedsAction: "Bara de som behöver åtgärd",
  shown: (shown: number, total: number) => `Visar ${shown} av ${plural(total, "enhet", "enheter")}`,
  today: "I dag",
  todayCount: (count: number) => `${plural(count, "enhet", "enheter")} kontrollerade i dag`,
  csv: "Ladda ner CSV",
  csvFile: "enheter",
  csvHeader: ["Kod", "Serienummer", "Modell", "Programversion", "Läge", "Status", "Batteri bytt", "Batteriets ålder (år)", "Batterikapacitet (rått värde)",
    "AIR+", "Aktiv tid (min)", "Klockans fel (s)", "Backupminne (stämplingar)", "Senast kontrollerad", "Av", "Behöver åtgärd", "Anteckning"],
  modes: { 2: "Kontroll", 3: "Start", 4: "Mål", 5: "Avläsning", 7: "Nollställning", 10: "Check", 1: "SIAC-special", 11: "Utskrift",
    18: "Kontroll (AIR+)", 19: "Start (AIR+)", 20: "Mål (AIR+)", 21: "Avläsning (AIR+)" } as Record<number, string>
} as const;
