"use client";

import Link from "next/link";
import { useState } from "react";
import { publicRaceSv } from "../../i18n/public-race-sv";
import { hubEn, qrEn } from "../../i18n/public-en";
import { useLanguage } from "../language-provider";
import { Button } from "../ui";
import { AppCode } from "../public-link-share";
import styles from "./public-race.module.css";

type Size = "A4" | "A5";

/**
 * Arket med QR-koden (ADR-0172 beslut 4). Verktygsraden (tillbaka, storlek, skriv ut) syns bara på skärmen;
 * utskriften är bara arket. Hel sida skrivs på A4, halv sida på A5.
 */
export function QrSheet({ hubPath, eventName, details, qrImage, address, code, backLabel }: {
  hubPath: string; eventName: string; details: string; qrImage: string; address: string;
  /** Översynen 2026-11-29 (C): vägen tillbaka när arket inte hör till tävlingssidan (gruppens sida). */
  backLabel?: string | undefined;
  /** Koden för appen (översynen 2026-11-17): liten under adressen. */
  code: string;
}) {
  const en = useLanguage() === "en";
  const text = en ? qrEn : publicRaceSv.qr, back = backLabel ?? (en ? hubEn.back : publicRaceSv.hub.back);
  const [size, setSize] = useState<Size>("A4");
  return <div className={styles.qrPage}>
    <style>{`@page { size: ${size} portrait; margin: 12mm; }`}</style>
    <div className={styles.qrTools}>
      <Link href={hubPath}>{back}</Link>
      <fieldset>
        <legend>{text.size}</legend>
        {(["A4", "A5"] as const).map(value => <label key={value}>
          <input type="radio" name="qr-size" value={value} checked={size === value} onChange={() => setSize(value)} />
          {value === "A4" ? text.a4 : text.a5}
        </label>)}
      </fieldset>
      <Button variant="primary" onClick={() => window.print()}>{text.print}</Button>
    </div>
    <article className={styles.sheet} data-size={size} aria-label={text.title}>
      <h1>{eventName}</h1>
      <p className={styles.sheetMeta}>{details}</p>
      <p className={styles.sheetLine}>{text.line}</p>
      {/* En SVG som data-URL från servern: skarp i alla storlekar och vid utskrift. */}
      <img src={qrImage} alt={text.image(eventName)} />
      <p className={styles.sheetScan}>{text.scan}</p>
      <p className={styles.sheetAddress}>{address}</p>
      <AppCode code={code} className={styles.sheetCode} />
    </article>
  </div>;
}
