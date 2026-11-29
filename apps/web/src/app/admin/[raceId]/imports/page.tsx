import { RaceBack } from "../../../../components/race-administrator/race-back";
import { ImportAdmin } from "../../../../components/import-admin";
import { importEn } from "../../../../i18n/import-admin-en";
import { importSv } from "../../../../i18n/import-admin-sv";
import { pickTexts } from "../../../../lib/language";
import { currentLanguage } from "../../../../lib/language-server";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export default async function ImportAdminPage({ params }: { params: Promise<{ raceId: string }> }) {
  const { raceId } = await params;
  const text = pickTexts(await currentLanguage(), importSv, importEn);
  return <main className={`${styles.page} stack`}>
    {/* Översynen 2026-11-29 (B7): «‹ tävlingen» till Anmälda; i telefonen har tävlingens sidhuvud «‹». */}
    <RaceBack raceId={raceId} section="ENTRIES" />
    <section><h1>{text.pageHeading}</h1>
      <p>{text.pageLead}</p></section>
    <ImportAdmin raceId={raceId} />
  </main>;
}
