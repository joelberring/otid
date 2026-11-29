import type { CSSProperties } from "react";
import { Logo } from "./logo";
import styles from "./wordmark.module.css";

/**
 * Ordbilden (docs/form.md, steg F3): loggan (ringen med «tid») och ordet «o-tid» i Poppins Bold, små bokstäver, i bläck,
 * bredvid. Överst i datorns meny och i det publika sidhuvudet. Ordet är dekor för skärmläsare; länken runt har namnet.
 * `compact`: bara ringen (ikonremsan).
 */
export function Wordmark({ size = 38, compact = false, className }: { size?: number; compact?: boolean; className?: string | undefined }) {
  return <span className={`${styles.wordmark}${className ? ` ${className}` : ""}`} style={{ "--wordmark-size": `${size}px` } as CSSProperties}>
    <Logo size={size} className={styles.logo} />
    {!compact && <span className={styles.word} aria-hidden="true">o-tid</span>}
  </span>;
}
