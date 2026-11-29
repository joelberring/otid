import type { Metadata } from "next";
import { NewChoicesPage } from "../../../components/organizer-hub/new-choices-page";
import { hubEn } from "../../../i18n/hub-en";
import { hubSv } from "../../../i18n/hub-sv";
import { currentLanguage } from "../../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${await currentLanguage() === "en" ? hubEn.newLabel : hubSv.newLabel} – O-Tid`, robots: { index: false, follow: false } };
}

/** Steg F4: «+» i telefonens sidhuvud (egen sida, så att bakåt stänger den). */
export default function Page() {
  return <NewChoicesPage />;
}
