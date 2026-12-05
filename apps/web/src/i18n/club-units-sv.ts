import { plural } from "./plural";

/** Ägaren 2026-12-05: klubbens sida Kontrollera enheter (experimentell): enheterna i serie före en tävling. */
export const clubUnitsSv = {
  title: "Kontrollera enheter",
  experimentalTag: "(experimentell)",
  back: "Till klubben",
  loading: "Hämtar klubbens enheter …",
  loadFailed: "Klubbens enheter kunde inte hämtas. Försök igen.",
  experimental: {
    title: "Experimentell funktion",
    lines: [
      "Sidan är inte provad med riktiga SPORTident-enheter än.",
      "Att läsa ut ändrar ingenting i enheten.",
      "Att ställa klocka, kod eller läge skriver till enheten. Kontrollera en enhet mot SPORTident Config+ innan du litar på det, och före en tävling.",
      "Backupminnet töms aldrig.",
      "Ser något fel ut: ladda ner råloggen och skicka den."
    ]
  },
  readOnly: "Du ser klubbens enhetsregister. Att kontrollera och ställa in enheter kräver att du är ledare eller administratör i klubben.",
  noSerial: "Att kontrollera enheter kräver Chrome eller Edge på en dator, eller Chrome på Android. Registret visas ändå här nedanför.",
  register: "Klubbens enhetsregister",
  start: {
    title: "Före start",
    help: "Välj innan du ansluter. Allt är avslaget från början.",
    setClock: "Ställ klockan efter datorn",
    setClockHelp: "Skriver klockan till varje enhet som läses i serien.",
    confirm: "Klockan skrivs till varje enhet som läses i serien, utan att fråga för varje enhet. Klockan ställs efter den här datorns klocka. Fortsätt?",
    confirmAction: "Ja, ställ klockan på varje enhet",
    cancel: "Avbryt",
    clockSource: "Klockan ställs efter den här datorns klocka.",
    clockSkew: (seconds: number) => `Varning: datorns klocka skiljer ${Math.abs(Math.round(seconds))} s från serverns (går ${seconds > 0 ? "efter" : "före"}). `
      + "Ställ datorns klocka innan du ställer enheternas."
  },
  connectHelp: "Anslut huvudstationen (BSM7/BSM8) med USB. O-Tid sätter den i fjärrläge för varje enhet och tillbaka i direktläge efteråt.",
  readNext: "Läs nästa enhet",
  keyHint: "Lägg enheten mot huvudstationen och tryck på knappen, mellanslag eller Enter.",
  reading: "Läser enheten …",
  writing: "Skriver till enheten …",
  done: "Klar – lägg nästa enhet",
  doneAttention: "Klar, men enheten behöver åtgärd – sedan nästa enhet",
  failed: "Läsningen gick inte",
  sameAgain: (times: number) => `Samma enhet igen (läst ${times} gånger nu). Raden är uppdaterad.`,
  retry: "Försök igen",
  skip: "Hoppa över",
  tally: (count: number) => `${plural(count, "enhet", "enheter")} kontrollerade nu`,
  session: "Kontrollerade nu",
  sessionHelp: "Det som behöver åtgärd står överst. Fliken Enheter visar vilka som kontrollerats i dag.",
  failedRow: (time: string) => `Läsfel ${time}, ingen enhet sparad`,
  attention: { battery: "Gammalt batteri", clock: "Klockan går fel", broken: "Trasig eller ska bytas", "clock-not-set": "Klockan ställdes inte",
    "config-failed": "Koden eller läget ändrades inte", "not-saved": "Inte sparad i registret", "read-error": "Läsfel" },
  saved: "Sparad i registret.",
  notSaved: "Kunde inte sparas i registret. Läs enheten igen.",
  card: {
    batteryAge: "Batteriets ålder",
    clock: "Klockans fel",
    clockSeconds: (seconds: number | null) => seconds === null ? "kunde inte läsas" : `${seconds > 0 ? "+" : seconds < 0 ? "−" : ""}${Math.abs(Math.round(seconds))} s`,
    backup: "Backupminne",
    backupCount: (count: number) => plural(count, "stämpling", "stämplingar"),
    clockSet: (before: string, after: string) => `Klockan ställd: ${before} → ${after}.`,
    clockNotSet: "KLOCKAN STÄLLDES INTE. Enheten har kvar sin gamla tid."
  },
  config: {
    open: "Ändra kod/läge",
    title: "Ändra kod/läge",
    code: "Kod (1–511, tomt = ändra inte)",
    mode: "Läge",
    keep: "Ändra inte",
    submit: "Gå vidare",
    nothing: "Välj en ny kod (1–511) eller ett nytt läge.",
    confirm: (serial: number) => `Skriva till enheten ${serial}? Kontrollera att det är den som ligger mot huvudstationen.`,
    confirmAction: "Bekräfta och skriv",
    cancel: "Avbryt",
    ok: "Ändringen gick fram (enheten läst igen):",
    failed: "ÄNDRINGEN GICK INTE FRAM. Kontrollera enheten med SPORTident Config+ innan den används.",
    result: (label: string, before: string, after: string, ok: boolean) => `${label}: ${before} → ${after}${ok ? "" : " (inte som valt)"}`
  }
} as const;
