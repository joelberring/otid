/**
 * Ägaren 2026-12-06: «Ladda upp GPS-spår (GPX)» på löparens resultatsida, utan inloggning. Engelska i
 * public-route-upload-en.ts.
 */
export const publicRouteUploadSv = {
  open: "Ladda upp GPS-spår (GPX)",
  help: "Spåret kopplas till löparen och syns för alla i vägvalen. Bara tiden mellan start och mål visas.",
  file: "GPX-fil",
  fileHelp: "Filen från klockan eller appen (högst 8 MB).",
  upload: "Ladda upp",
  saving: "Laddar upp …",
  chooseFile: "Välj en GPX-fil.",
  saved: (covered: number, legs: number) => legs === 0
    ? "Spåret är sparat. Det kopplas till sträckorna när löparen har tider."
    : `Spåret är sparat och täcker ${covered} av ${legs} sträckor.`,
  coversNothing: (route: string | undefined, run: string | undefined) =>
    "Spåret är sparat men täcker ingen sträcka. Kontrollera att filen är från rätt dag och att klockans tid stämmer" +
    (route && run ? `: spåret går ${route}, loppet ${run}.` : route ? `: spåret går ${route}.` : ".") +
    " Kontakta arrangören om spåret ska bytas.",
  showRoutes: "Se vägvalen i sträcktidsanalysen",
  errors: {
    exists: "Löparen har redan ett GPS-spår. Kontakta arrangören om det är fel.",
    invalid: "Filen är ingen GPX-rutt som går att läsa.",
    noTimes: "Spåret saknar tider. Ladda upp GPX-filen från klockan eller appen, inte en ritad rutt.",
    tooLarge: "Filen är för stor (högst 8 MB).",
    rateLimited: "För många uppladdningar just nu. Försök igen om en stund.",
    notFound: "Löparen har inget publicerat resultat att koppla spåret till.",
    failed: "Spåret kunde inte sparas. Försök igen."
  }
};
