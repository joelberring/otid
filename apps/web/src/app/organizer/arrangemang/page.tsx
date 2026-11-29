import type { Metadata } from "next";
import { Suspense } from "react";
import { EventsPage } from "../../../components/organizer-hub/events-page";
import { hubEn } from "../../../i18n/hub-en";
import { hubSv } from "../../../i18n/hub-sv";
import { currentLanguage } from "../../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${await currentLanguage() === "en" ? hubEn.eventsTitle : hubSv.eventsTitle} – O-Tid`, robots: { index: false, follow: false } };
}

/** Steg F4: Träningar och tävlingar. Sök och filter står i adressen (läses i klienten). */
export default function Page() {
  return <Suspense><EventsPage /></Suspense>;
}
