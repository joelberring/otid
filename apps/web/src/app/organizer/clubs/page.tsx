import type { Metadata } from "next";
import { ClubsPage } from "../../../components/organizer-hub/clubs-page";
import { hubEn } from "../../../i18n/hub-en";
import { hubSv } from "../../../i18n/hub-sv";
import { currentLanguage } from "../../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${await currentLanguage() === "en" ? hubEn.clubsTitle : hubSv.clubsTitle} – O-Tid`, robots: { index: false, follow: false } };
}

/** Steg F4: Klubb – klubbytorna och träningsgrupperna (förut remsan Mina klubbar i Mitt O-Tid). */
export default function Page() {
  return <ClubsPage />;
}
