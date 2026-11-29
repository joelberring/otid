/**
 * Steg F8 (docs/form.md skal 2): banläggningen och dess sidor (layout, utskrift, kontrollbeskrivningar, kartfel) är ett arbetsläge som
 * fyller fönstret med sin egen rad och väg tillbaka överst – utan det publika sidhuvudet och sidfoten (globals.css, `data-work-mode`).
 */
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <><span data-work-mode hidden />{children}</>;
}
