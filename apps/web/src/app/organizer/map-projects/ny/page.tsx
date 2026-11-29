import type { Metadata } from "next";
import { NewMapPage } from "../../../../components/map-project/new-map-page";
import { mapProjectEn } from "../../../../i18n/map-project-en";
import { mapProjectSv } from "../../../../i18n/map-project-sv";
import { sv } from "../../../../i18n/sv";
import { currentLanguage } from "../../../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  const text = await currentLanguage() === "en" ? mapProjectEn : mapProjectSv;
  return { title: `${text.list.newTitle} – ${sv.appName}`, robots: { index: false, follow: false } };
}

/** Steg F4: «Ny karta» – en ny karta eller ett kartprojekt från en kartfil. Behörigheten avgörs av API:et. */
export default function NewMapRoute() {
  return <NewMapPage />;
}
