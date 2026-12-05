import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClubUnitsPage } from "../../../../../components/club-units/club-units-page";
import { clubUnitsEn } from "../../../../../i18n/club-units-en";
import { clubUnitsSv } from "../../../../../i18n/club-units-sv";
import { sv } from "../../../../../i18n/sv";
import { currentLanguage } from "../../../../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  const text = await currentLanguage() === "en" ? clubUnitsEn : clubUnitsSv;
  return { title: `${text.title} – ${sv.appName}`, robots: { index: false, follow: false } };
}

/** Ägaren 2026-12-05: klubbens Kontrollera enheter (experimentell). Aldrig publik; behörigheten avgörs av API:et. */
export default async function Page({ params }: { params: Promise<{ clubId: string }> }) {
  const { clubId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(clubId)) notFound();
  return <ClubUnitsPage key={clubId} clubId={clubId} />;
}
