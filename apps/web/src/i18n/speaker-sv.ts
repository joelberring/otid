/** Speakersidan (ADR-0170 beslut 2): en egen sida för en speakerskärm som uppdateras av sig själv. */
export const speakerSv = {
  title: "Speaker",
  updatedAt: (time: string) => `Uppdaterad ${time}`,
  offline: "Ingen anslutning – visar senast hämtade",
  stale: "Kunde inte uppdatera – visar senast hämtade",
  loading: "Hämtar läget …",
  loadError: "Läget kunde inte hämtas. Sidan försöker igen av sig själv.",
  loginNeeded: "Logga in som arrangör för att se speakersidan.",
  login: "Logga in",
  /** Steg F7 (C06): vägen tillbaka till arbetsytan och kolumnerna i Senast i mål. */
  backTo: (race: string) => `Tillbaka till ${race}`,
  columns: { time: "Tid", name: "Namn", className: "Klass", result: "Sluttid", place: "Plats" },
  latestTitle: "Senast i mål",
  latestEmpty: "Ingen har gått i mål ännu.",
  leadersTitle: "Ledare per klass",
  leadersEmpty: "Inga godkända resultat ännu.",
  allClasses: "Alla klasser",
  classFilter: "Klass",
  forestTitle: "Kvar i skogen",
  forestEmpty: "Ingen är kvar i skogen.",
  forestNotStarted: "Tävlingen har inte börjat.",
  forestCount: (count: number) => `${count} kvar`,
  /** Lottad starttid som inte har passerat: räknas inte som kvar i skogen. */
  forestAwaitingStart: (count: number) => `Inte startat: ${count}`,
  relayTitle: "Lag per sträcka",
  relayOut: (leg: number, count: number) => `Ute på sträcka ${leg}: ${count}`,
  relayFinished: (count: number) => `I mål: ${count}`,
  team: (number: number, name: string) => `${number} ${name}`,
  /** Steg 47: stafettsträckan på raden i "Senast i mål". */
  relayLeg: (number: number, name: string, leg: number, variant: string | null, restarted: boolean) =>
    [`Lag ${number} ${name}`, `sträcka ${leg}`, variant ? `variant ${variant}` : "", restarted ? "omstart" : ""].filter(Boolean).join(" · "),
  place: (position: number) => `${position}.`,
  noTime: "–",
  noResult: "Inget resultat",
  statuses: { OK: "Godkänd", OVERTIME: "Maxtid överskriden", MP: "Felstämplad", DSQ: "Diskvalificerad", OOC: "Utom tävlan", DNS: "Ej start", DNF: "Ej fullföljt",
    NT: "Deltog" }
} as const;
