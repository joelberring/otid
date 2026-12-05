import { plural } from "./plural";

/**
 * ADR-0170 tillägg 2026-12-05: avanmälda löpare. Före anmälningsstoppet stryks de, efter stoppet blir de återbud (ska betala),
 * från tävlingsdagen ej start. Panelen "Avanmälda före tävlingen", listan "Återbud (ska betala)" och "Ordinarie anmälningsstopp".
 */
export const withdrawnEntriesSv = {
  deadline: {
    title: "Ordinarie anmälningsstopp",
    help: "Avanmälda före stoppet stryks helt. Avanmälda efter stoppet ska ändå betala och blir återbud: de syns inte i några listor " +
      "men står kvar under Resultat → Efterarbete → Återbud. Avgörs av när O-Tid ser avanmälan. Tomt = en vecka före tävlingen kl 23.59.",
    date: "Datum",
    time: "Klockslag",
    save: "Spara",
    clear: "Använd en vecka före",
    inUse: (when: string, source: "SETTING" | "DEFAULT") => source === "DEFAULT" ? `Används nu: ${when} – en vecka före tävlingen.`
      : `Används nu: ${when}.`,
    saved: "Anmälningsstoppet är sparat.",
    invalid: "Skriv ett datum och ett klockslag (TT.MM).",
    failed: "Anmälningsstoppet kunde inte sparas. Försök igen."
  },
  review: {
    rule: (when: string, source: "SETTING" | "DEFAULT") => `Före tävlingsdagen stryks den som avanmält sig före anmälningsstoppet (${when}${
      source === "DEFAULT" ? ", en vecka före tävlingen" : ""}) och den som avanmält sig efter blir återbud – ska betala, syns inte i ` +
      "listorna men står kvar under Resultat. Välj per löpare. Från tävlingsdagen blir det ej start.",
    raceDay: "Blir ej start. Deltagaren och historiken finns kvar.",
    choiceLabel: (name: string) => `Vad blir ${name}?`,
    choice: { STRIKE: "Stryk", LATE: "Återbud" },
    action: { STRIKE: "Stryks (avanmäld före anmälningsstoppet)", LATE: "Återbud (avanmäld efter anmälningsstoppet – ska betala)" },
    card: { REACTIVATED: "Brickan kopplas igen.", TAKEN: "Brickan används av någon annan: återställs utan bricka.", NONE: "" },
    variant: { KEPT: "Behåller sin variant.", NEW: "Varianten finns inte längre: får en ny som en efteranmäld.", NONE: "" },
    clearsDidNotStart: "Ej start tas bort."
  },
  panel: {
    title: (count: number) => `Avanmälda före tävlingen (${count})`,
    help: "De här står som ej start sedan före tävlingsdagen och visas som Ej start i resultatlistan. Stryk dem som avanmält sig före " +
      "anmälningsstoppet; den som avanmält sig efter stoppet ska betala och blir återbud. Båda döljs i alla listor och exporter. " +
      "Går inte att ångra här.",
    sources: { EVENTOR: "Avanmäld i Eventor", MANUAL: "Ej start för hand" },
    when: (when: string, source: string) => `${source} ${when}`,
    suggested: { STRIKE: "Före stoppet", LATE: "Efter stoppet" },
    strike: "Stryk",
    late: "Återbud",
    keep: "Låt stå som ej start",
    confirm: (action: string) => `${action} – går inte att ångra`,
    cancel: "Avbryt",
    done: { STRIKE: (name: string) => `${name} är struken.`, LATE: (name: string) => `${name} är återbud.`,
      KEEP: (name: string) => `${name} står kvar som ej start.` },
    stale: "Löparen har ändrats sedan listan hämtades. Listan är uppdaterad.",
    failed: "Det gick inte att spara. Försök igen.",
    loadFailed: "Avanmälda före tävlingen kunde inte hämtas.",
    notice: (count: number) => `${plural(count, "löpare", "löpare")} står som ej start sedan före tävlingen. Stryk dem eller gör dem till återbud under Anmälda.`,
    open: "Öppna Anmälda"
  },
  late: {
    title: "Återbud (ska betala)",
    help: "Avanmälda efter anmälningsstoppet. De syns inte i startlistor, resultat, avläsningen eller exporterna (som en struken), men " +
      "ska betala: avgiften faktureras i Eventor.",
    refresh: "Uppdatera",
    loading: "Hämtar listan …",
    failed: "Listan kunde inte hämtas. Försök igen.",
    count: (count: number) => plural(count, "återbud", "återbud"),
    download: "Ladda ner CSV",
    empty: "Inga återbud.",
    headers: { name: "Namn", club: "Klubb", className: "Klass", card: "Bricka", seen: "Avanmäld", source: "Källa", paid: "Betald på plats" },
    sources: { EVENTOR: "Eventor-uppdateringen", MANUAL: "Ej start för hand" },
    unknown: "–",
    fileName: "aterbud"
  }
};
