"use client";

import { accountBenefitsSv } from "../i18n/account-benefits-sv";
import { accountBenefitsEn } from "../i18n/account-benefits-en";
import { useTexts } from "./language-provider";
import styles from "./organizer-workspace.module.css";

/**
 * Ägaren 2026-11-22: vad ett konto ger, bredvid inloggningen och registreringen (under formuläret i mobilen). Steg F6 (skissen D08):
 * ingen ruta – «Gratis.», punktlistan och löftena som en liten dämpad text; rubrikerna finns för skärmläsare.
 */
export function AccountBenefits() {
  const text = useTexts(accountBenefitsSv, accountBenefitsEn);
  return <aside className={styles.benefits} aria-labelledby="account-benefits-title" data-testid="account-benefits">
    <h2 id="account-benefits-title" className="visually-hidden">{text.title}</h2>
    <p className={styles.benefitsFree}><strong>{text.free}</strong> {text.freeText}</p>
    <ul>{text.items.map(item => <li key={item}>{item}</li>)}</ul>
    <div className={styles.benefitsSmall}>
      <h3 className="visually-hidden">{text.promisesTitle}</h3>
      <ul>{text.promises.map(item => <li key={item}>{item}</li>)}</ul>
      <p>{text.eventorTip}</p>
      <p>{text.noAccount}</p>
    </div>
  </aside>;
}
