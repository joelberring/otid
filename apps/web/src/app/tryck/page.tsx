import { PrintLinkPage } from "../../components/print-link/print-link-page";

export const dynamic = "force-dynamic";

/** ADR-0231: sidan som tryckaren öppnar med länken (`/tryck#<nyckel>`) och koden. Allt läses i webbläsaren med nyckeln i huvudena. */
export default function Page() {
  return <PrintLinkPage />;
}
