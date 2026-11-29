import Link from "next/link";
import type { PublicRaceListItem } from "@o-tid/application";
import { shownRaceName } from "@o-tid/domain";
import { publicRaceSv } from "../../i18n/public-race-sv";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { hasSplitAnalysis, raceHubPath } from "../../lib/public-race-format";
import { publicLinksEn, raceTypeNamesEn } from "../../i18n/public-en";
import type { Language } from "../../lib/language";
import { DateTile, ListRow, RowList } from "../ui";
import styles from "../home/start.module.css";

export type RaceListTiming = "ONGOING" | "UPCOMING" | "RECENT";

/**
 * Startsidans rader (ADR-0172 beslut 4, steg F6 skisserna D01 och D02). Kommande och Genomförda är täta rader med datumbricka:
 * namnet, typ · arrangörsklubb, och hela raden leder till tävlingssidan. Pågår nu är en gul rad per tävling med «I dag 18.30»
 * (eller «Pågår»). Följdlänkarna som gäller just då står små till höger på datorn: Live och resultat på tävlingsdagen,
 * startlistan när den är publicerad, resultat och sträcktider efteråt. I telefonen är raden länken. Inga adminlänkar.
 */
export function RaceList({ races, timing, language = "sv" }: { races: readonly PublicRaceListItem[]; timing: RaceListTiming;
  language?: Language }) {
  const text = language === "en" ? publicLinksEn : publicRaceSv.links;
  const typeName = (type: PublicRaceListItem["raceType"]) => language === "en" ? raceTypeNamesEn[type] : raceTypeSv.types[type].name;
  const links = (race: PublicRaceListItem) => {
    const started = timing !== "UPCOMING";
    // En fest har en egen sida (/fest/) utan Live.
    const shown = [timing === "ONGOING" && race.raceType !== "PARTY" && <Link key="live" href={`${raceHubPath(race.shortCode)}/live`}>{text.live}</Link>,
      started && <Link key="results" href={`/results/${race.raceId}`}>{text.results}</Link>,
      timing === "RECENT" && hasSplitAnalysis(race.raceType) && <Link key="splits" href={`/results/${race.raceId}/splits`}>{text.splits}</Link>,
      race.startListPublished && timing !== "RECENT" && <Link key="start" href={`/starts/${race.raceId}`}>{text.startList}</Link>]
      .filter(Boolean);
    return shown.length > 0 ? <nav className={styles.raceLinks} aria-label={race.eventName}>{shown}</nav> : undefined;
  };
  const details = (race: PublicRaceListItem) => [shownRaceName(race.eventName, race.raceName), typeName(race.raceType), race.organiserName]
    .filter(Boolean).join(" · ");
  if (timing === "ONGOING") return <ul className={styles.ongoing}>
    {races.map(race => <li key={race.raceId} className={styles.ongoingRow}>
      <Link className={styles.ongoingLink} href={raceHubPath(race.shortCode)}>
        <span className={styles.ongoingMark}>{race.firstStartTime
          ? `${text.today} ${language === "en" ? race.firstStartTime : race.firstStartTime.replace(":", ".")}` : text.ongoing}</span>
        <span className={styles.ongoingName}>{race.eventName}</span>
        <span className={styles.ongoingMeta}>{details(race)}</span>
        <span className={styles.ongoingArrow} aria-hidden="true">→</span>
      </Link>
      {links(race)}
    </li>)}
  </ul>;
  return <RowList>
    {races.map(race => <ListRow key={race.raceId} href={raceHubPath(race.shortCode)} date={<DateTile date={race.raceDate} />}
      title={race.eventName} meta={details(race)} actions={links(race)} />)}
  </RowList>;
}
