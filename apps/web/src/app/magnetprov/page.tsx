import type { Metadata } from "next";
import { MagnetMeter } from "../../components/bingo/magnet-meter";
import { bingoEn } from "../../i18n/bingo-en";
import { bingoSv } from "../../i18n/bingo-sv";
import { currentLanguage } from "../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${await currentLanguage() === "en" ? bingoEn.meter.title : bingoSv.meter.title} – O-Tid`, robots: { index: false } };
}

/** Mätsidan för magnetstämpling i O-Tids app (prov, ADR-0227 tillägg 2026-12-01). Publik, utan inloggning; kräver appen. */
export default function MagnetTestPage() {
  return <MagnetMeter />;
}
