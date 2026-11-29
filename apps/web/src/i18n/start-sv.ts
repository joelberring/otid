/**
 * Steg F9 (ADR-0170 tillägg 2026-11-29): förstasidan med två block – vad O-Tid är och det som händer nu –, Nytt, de tre delarna,
 * Kommande och Genomförda. Sökningen är ett litet fält i sidhuvudet (`siteSearch`).
 */
export const startSv = {
  metaTitle: "O-Tid – banor, kartor och tid för orientering",
  metaDescription: "Lägg banor, rita kartor och ta tid för orientering – från träningskväll till tävling. Gratis. "
    + "Startlistor, resultat och sträcktider utan inloggning.",
  /** Rubriken i två rader (blocket bryter här). */
  titleLines: ["Banor, kartor", "och tid"],
  lead: "För orientering. Lägg banor, rita kartor och ta tid – från träningskväll till tävling. Gratis.",
  leadShort: "För orientering. Från träningskväll till tävling. Gratis.",
  createAccount: "Skapa konto",
  signIn: "Logga in",
  toMyOtid: "Till Mitt O-Tid",
  /** Blocket till höger: gult för i dag, ljust annars. */
  nowTitle: "Pågår nu",
  todayTitle: "I dag",
  nextTitle: "Nästa",
  latestTitle: "Senaste resultat",
  tonight: "I kväll",
  laterToday: "Senare i dag",
  moreToday: (count: number) => count === 1 ? "1 lopp till i dag" : `${count} lopp till i dag`,
  allRaces: "Alla tävlingar",
  firstStart: (time: string) => `första start ${time}`,
  news: "Nytt",
  allNews: "Alla nyheter",
  all: "Alla",
  allUpcoming: "Alla kommande",
  allResults: "Alla resultat",
  partsTitle: "Det här gör du med O-Tid",
  parts: [
    { title: "Lägg banor", text: "Rita banor på din karta, gaffla och skriv ut.",
      alt: "Banläggningen i O-Tid: en bana med start, kontroller och mål på en orienteringskarta, och banorna i en lista bredvid." },
    { title: "Rita kartor", text: "Gör och uppdatera orienteringskartor i webbläsaren.",
      alt: "Kartredigeraren i O-Tid: en orienteringskarta med ritverktygen och symbolerna bredvid." },
    { title: "Ta tid", text: "Läs av brickor, också utan nät. Resultat och live direkt.",
      alt: "Avläsningen i O-Tid: beskedet för en löpare som har läst av sin bricka, med stationens läge och de senaste avläsningarna." }
  ],
  moreTitle: "Mer",
  mapBank: "Publik kartbank",
  about: "Om O-Tid",
  /** Sidan «Alla nyheter» (`/nytt`). */
  newsPageTitle: "Nytt i O-Tid",
  newsPageEmpty: "Inga nyheter just nu.",
  newsMetaDescription: "Nyheter om O-Tid: nya funktioner, tävlingar och klubbarnas nyheter."
} as const;
