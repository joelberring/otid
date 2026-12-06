/** Ägaren 2026-12-06: direktanmälda och kartor kvar (Kartor till starten → Direktanmälda). */
export const directEntriesSv = {
  tab: "Direktanmälda",
  title: "Direktanmälda",
  help: "De som anmält sig själva på tävlingsdagen, per bana och variant. Skriv namnet på en karta med samma bana och variant och lägg den vid starten.",
  off: "Direktanmälan räknar inte kartorna (Inställningar → Självregistrering). Listan visar ändå de direktanmälda.",
  stockTitle: "Kartor kvar",
  source: {
    BACKS: "Tryckta kartor räknas ur baksidornas senaste utskrift.",
    BUNDLE: "Tryckta kartor räknas ur kartbuntslistans senaste utskrift.",
    PLAN: "Ingen utskrift är sparad: tryckta kartor räknas ur nuvarande plan och räkningen går inte ned förrän kartbuntslistan eller baksidorna skrivs ut här."
  },
  course: "Bana", variant: "Variant", printed: "Tryckta", runners: "Anmälda", left: "Kvar",
  map: "Karta", number: "Nr", name: "Namn", club: "Klubb", className: "Klass", card: "Bricka", start: "Start", registered: "Anmäld",
  freeStart: "Fri start",
  empty: "Inga direktanmälda än.",
  count: (count: number) => count === 1 ? "1 direktanmäld" : `${count} direktanmälda`,
  print: "Skriv ut listan",
  refresh: "Uppdatera"
} as const;
