import Link from "next/link";
import { startEn } from "../../i18n/start-en";
import { startSv } from "../../i18n/start-sv";
import type { Language } from "../../lib/language";
import styles from "./home-parts.module.css";

/** Skärmbilderna (3:2, `pnpm startbilder`, tests/e2e/startbilder.spec.ts): svenska i `/startsida/`, engelska i `/startsida/en/`. */
const IMAGES = ["banor", "kartor", "tid"] as const;
export const START_IMAGE = { width: 960, height: 640 } as const;
/** Inloggad: verktyget (Lägg banor, Kartor, Träningar och tävlingar där avläsningen öppnas). Utloggad: skapa konto. */
const TOOLS = ["/organizer/banor", "/organizer/map-projects", "/organizer/arrangemang"] as const;

/**
 * De tre delarna (steg F9, skissen E01/E02): «1 Lägg banor», «2 Rita kartor», «3 Ta tid» med en riktig skärmbild ur banläggningen,
 * kartredigeraren och avläsningen, lila siffra, rubrik och en mening. Hela rutan är länken. Bilderna har mått och hämtas först när de
 * syns. I telefonen täta rader utan bild.
 */
export function HomeParts({ language, signedIn }: { language: Language; signedIn: boolean }) {
  const text = language === "en" ? startEn : startSv;
  return <section className={styles.parts} aria-labelledby="delar-rubrik" data-testid="home-parts">
    <h2 id="delar-rubrik" className="visually-hidden">{text.partsTitle}</h2>
    <ol className={styles.list}>
      {text.parts.map((part, index) => <li key={IMAGES[index]}>
        <Link className={styles.part} href={signedIn ? TOOLS[index]! : "/organizer?konto=skapa"}>
          <img src={`/startsida/${language === "en" ? "en/" : ""}${IMAGES[index]}.webp`} alt={part.alt} width={START_IMAGE.width}
            height={START_IMAGE.height} loading="lazy" decoding="async" />
          <span className={styles.number} aria-hidden="true">{index + 1}</span>
          <div className={styles.words}>
            <h3 className={styles.title}>{part.title}</h3>
            <span className={styles.text}>{part.text}</span>
          </div>
          <span className={styles.arrow} aria-hidden="true">→</span>
        </Link>
      </li>)}
    </ol>
  </section>;
}
