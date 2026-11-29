import type { Metadata } from "next";
import { CoursesPage } from "../../../components/organizer-hub/courses-page";
import { hubEn } from "../../../i18n/hub-en";
import { hubSv } from "../../../i18n/hub-sv";
import { currentLanguage } from "../../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${await currentLanguage() === "en" ? hubEn.coursesTitle : hubSv.coursesTitle} – O-Tid`, robots: { index: false, follow: false } };
}

/** Steg F4: Banor – loppen där kontot lägger banor, och «Lägg banor». */
export default function Page() {
  return <CoursesPage />;
}
