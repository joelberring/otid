import type { Metadata } from "next";
import { CreateEventPage } from "../../../../components/organizer-hub/create-event-page";
import { hubEn } from "../../../../i18n/hub-en";
import { hubSv } from "../../../../i18n/hub-sv";
import { currentLanguage } from "../../../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${await currentLanguage() === "en" ? hubEn.createTitle : hubSv.createTitle} – O-Tid`, robots: { index: false, follow: false } };
}

/** Steg F4: «Ny träning eller tävling» som egen sida. */
export default function Page() {
  return <CreateEventPage />;
}
