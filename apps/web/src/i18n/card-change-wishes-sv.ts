/**
 * Ägaren 2026-12-06: «anmäl pinnbyte» på tävlingssidan och listan «Önskade brickbyten» i arbetsytan. Engelska i
 * card-change-wishes-en.ts.
 */
export const cardChangeWishesSv = {
  form: {
    title: "Anmäl brickbyte",
    open: "Ska du springa med en annan bricka? Anmäl brickbyte",
    intro: "Skriv ditt namn och den nya brickans nummer. Sekretariatet byter brickan åt dig.",
    name: "Namn",
    club: "Klubb (valfri)",
    className: "Klass (valfri)",
    chooseClass: "Välj klass",
    currentCard: "Nuvarande bricka (valfri)",
    newCard: "Ny bricka",
    cardHelp: "Siffrorna på brickan, till exempel 8123456.",
    message: "Meddelande (valfritt)",
    submit: "Skicka",
    saving: "Skickar …",
    trap: "Lämna tomt",
    privacy: "Bara arrangören ser önskan.",
    privacyLink: "Om personuppgifter",
    receipt: "Tack, sekretariatet ser din önskan.",
    receiptCard: (card: string) => `Ny bricka: ${card}.`,
    again: "Anmäl ett brickbyte till",
    errors: {
      name: "Skriv ditt namn (högst 120 tecken).",
      club: "Klubben får vara högst 80 tecken och innehålla bokstäver.",
      classId: "Välj en klass i listan.",
      currentCardNumber: "Skriv den nuvarande brickan med siffror (1–9 999 999), eller lämna tomt.",
      newCardNumber: "Skriv den nya brickan med siffror (1–9 999 999). Den ska skilja sig från den nuvarande.",
      message: "Meddelandet får vara högst 300 tecken.",
      closed: "Det går inte att anmäla brickbyte här just nu. Kontakta sekretariatet.",
      rateLimited: "För många önskningar på kort tid. Vänta några minuter och försök igen.",
      failed: "Önskan kunde inte skickas. Försök igen."
    }
  },
  setting: {
    title: "Brickbyte",
    label: "Löpare kan anmäla brickbyte på tävlingssidan",
    help: "Ett kort formulär på den publika tävlingssidan (utan inloggning) fram till och med tävlingsdagen när tävlingen är publicerad. " +
      "Önskningarna står under Anmälda medan valet är på; inget ändras på löparen förrän du byter brickan.",
    on: "Anmälan av brickbyte är på.",
    off: "Anmälan av brickbyte är av.",
    failed: "Valet kunde inte sparas. Försök igen."
  },
  list: {
    title: (fresh: number) => `Önskade brickbyten (${fresh} ${fresh === 1 ? "ny" : "nya"})`,
    help: "Från tävlingssidan. Öppna löparen, byt brickan och bocka av.",
    loadFailed: "Önskade brickbyten kunde inte hämtas.",
    refresh: "Uppdatera",
    card: (current: string | null, next: string) => current ? `${current} → ${next}` : `→ ${next}`,
    open: (name: string) => `Öppna ${name}`,
    byCard: "samma bricka",
    byName: "samma namn",
    noMatch: "Ingen deltagare med samma bricka eller namn.",
    done: "Klar",
    undo: "Ångra",
    doneBy: (when: string, by: string | null) => by ? `Klar ${when} av ${by}` : `Klar ${when}`,
    failed: "Det gick inte att spara. Försök igen.",
    notice: (fresh: number) => `${fresh} ${fresh === 1 ? "önskat brickbyte" : "önskade brickbyten"} att gå igenom.`,
    show: "Visa under Anmälda"
  }
};
