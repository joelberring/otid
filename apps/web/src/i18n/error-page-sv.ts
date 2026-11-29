/** Felsidorna (`app/error.tsx`, `app/global-error.tsx`): något oväntat gick fel i webbläsaren. */
export const errorPageSv = {
  title: "Något gick fel",
  body: "Sidan kunde inte visas. Det du redan sparat finns kvar. Försök igen, eller gå tillbaka till startsidan.",
  retry: "Försök igen",
  home: "Till startsidan",
  code: (digest: string) => `Felkod: ${digest}`,
  /** Steg F8: sidan som inte finns (`app/not-found.tsx`). */
  notFoundTitle: "Sidan finns inte",
  notFoundBody: "Adressen leder inte till någon sida i O-Tid. Den kan vara felskriven, eller så har sidan tagits bort.",
  myOtid: "Mitt O-Tid"
} as const;
