import { plural } from "./plural";

/**
 * ADR-0170 tillägg 2026-12-01: "Betald på plats" i deltagarkortet och efteranmälan, tävlingens val "Betalning på plats" och
 * listan "Tillagda i O-Tid" (underlag för fakturering). Avgifterna faktureras i Eventor; O-Tid sparar inga belopp.
 */
export const paidOnSiteSv = {
  settingTitle: "Betalning på plats",
  settingLabel: "Betalning på plats",
  settingHelp: "Visar rutan «Betald på plats» i deltagarkortet och vid efteranmälan. O-Tid sparar inga avgifter: de faktureras i Eventor, " +
    "och listan «Tillagda i O-Tid» under Resultat är grunden för att fakturera dem som lagts till här.",
  settingOn: "Betalning på plats är på.",
  settingOff: "Betalning på plats är av.",
  settingFailed: "Valet kunde inte sparas. Försök igen.",
  checkbox: "Betald på plats",
  paidBy: (when: string, by: string | null) => by ? `${when} av ${by}` : when,
  failed: "Betalningen kunde inte sparas. Försök igen.",
  list: {
    title: "Tillagda i O-Tid (för fakturering)",
    help: "De som lagts till i O-Tid och inte finns i Eventor: efteranmälda, direktanmälda vid avläsningen, nya ur okända brickor och " +
      "egna anmälningar. Avgifterna faktureras i Eventor; den här listan är grunden för att fakturera dem som lagts till här.",
    refresh: "Uppdatera",
    loading: "Hämtar listan …",
    failed: "Listan kunde inte hämtas. Försök igen.",
    count: (shown: number, total: number) => shown === total ? plural(total, "deltagare", "deltagare")
      : `${shown} av ${plural(total, "deltagare", "deltagare")}`,
    noEventor: "Tävlingen saknar Eventor-koppling, så alla deltagare är tillagda i O-Tid.",
    imported: (count: number) => `${plural(count, "deltagare", "deltagare")} från Eventor eller en inläst fil står inte här.`,
    unpaidOnly: "Bara obetalda",
    download: "Ladda ner CSV",
    empty: "Ingen deltagare är tillagd i O-Tid.",
    headers: { name: "Namn", club: "Klubb", className: "Klass", card: "Bricka", added: "Tillagd", how: "Hur", by: "Av",
      state: "Läge", paid: "Betald på plats" },
    sources: { LATE_ENTRY: "Efteranmälan", READOUT: "Direktanmälan vid avläsningen", UNKNOWN_CARD: "Okänd bricka, ny deltagare",
      SELF: "Egen anmälan", MANUAL: "Manuellt" },
    self: "deltagaren själv",
    unknown: "–",
    struck: "Struken",
    didNotStart: "Ej start",
    fileName: "tillagda-i-otid"
  }
};
