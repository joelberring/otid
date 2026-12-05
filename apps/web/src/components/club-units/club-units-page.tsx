"use client";

import { useEffect, useState } from "react";
import { clubUnitsEn } from "../../i18n/club-units-en";
import { clubUnitsSv } from "../../i18n/club-units-sv";
import { ClubDevicesPanel } from "../club-archive/club-devices-panel";
import { useClubDevices } from "../club-archive/use-club-devices";
import { useTexts } from "../language-provider";
import { hasWebSerial } from "../use-master-station";
import { Notice, Section, WorkHead } from "../ui";
import { UnitBatchPanel } from "./unit-batch-panel";
import styles from "./club-units.module.css";

/**
 * Ägaren 2026-12-05 («kolla alla klubbens sport-identenheter innan en tävling … under klubben»; «skriv att den är
 * experimentell»): klubbens arbetsläge Kontrollera enheter (`/organizer/clubs/[clubId]/enheter`). Ledare och administratörer
 * läser och ställer in enheter i serie; alla medlemmar ser registret. Behörigheten avgörs av API:et (`requireClubRole`).
 */
export function ClubUnitsPage({ clubId }: { clubId: string }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const register = useClubDevices(clubId);
  const [serial, setSerial] = useState<boolean>();
  useEffect(() => setSerial(hasWebSerial()), []);
  const list = register.list;
  return <main className="work-page" data-work-page>
    <WorkHead backHref={`/organizer/clubs/${encodeURIComponent(clubId)}#devices`} backName={list?.clubName || text.back} backLabel={text.back}
      title={<>{text.title} {text.experimentalTag}</>} titleIsHeading />
    <div className={styles.page}>
      <Notice tone="attention" role="note" className={styles.experimental} data-testid="unit-experimental">
        <p><strong>{text.experimental.title}</strong></p>
        <ul>{text.experimental.lines.map(line => <li key={line}>{line}</li>)}</ul>
      </Notice>
      {!list && (register.failed ? <Notice tone="error" role="alert">{text.loadFailed}</Notice> : <p role="status">{text.loading}</p>)}
      {list && !list.canRecord && <Notice data-testid="unit-read-only">{text.readOnly}</Notice>}
      {list?.canRecord && serial === false && <Notice tone="attention" data-testid="unit-no-serial">{text.noSerial}</Notice>}
      {list?.canRecord && serial && <UnitBatchPanel register={register} />}
      {list && <Section id="enheter-register" title={text.register}><ClubDevicesPanel register={register} /></Section>}
    </div>
  </main>;
}
