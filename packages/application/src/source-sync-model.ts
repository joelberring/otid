import type { SyncRow } from "@o-tid/contracts";
import type { CourseDataImport } from "@o-tid/iof-xml";
import type { EventorEntryFee } from "@o-tid/eventor";
import { sha256Hex } from "./serialization";

/**
 * Gemensam modell för uppdateringar från Eventor och banfiler (ADR-0170 beslut 4).
 * Källan sparas som en projektion (`source_snapshot.projection`); skillnaderna räknas
 * fram mot tävlingens nuvarande läge av rena funktioner och blir rader med en åtgärd.
 */

/** Eventor i O-Tids modell. Eventors id är extern identitet. */
export interface EventorProjection {
  readonly kind: "EVENTOR";
  readonly event: { readonly id: string; readonly name: string; readonly date: string; readonly clock: string | null;
    readonly form: "INDIVIDUAL" | "RELAY" | "OTHER" };
  readonly classes: readonly { readonly id: string; readonly name: string; readonly cancelled: boolean }[];
  readonly entries: readonly { readonly id: string; readonly classId: string; readonly givenName: string; readonly familyName: string;
    readonly club: string | null; readonly cardNumber: string | null;
    /** Eventors person- och klubb-id (PLAN.md steg 25); saknas i förhandsvisningar sparade före steg 25. */
    readonly personId?: string | null; readonly clubId?: string | null;
    /** Anmälans avgifter (Eventors avgifts-id, migration 0163); saknas i projektioner från före avgifterna. */
    readonly feeIds?: readonly string[] }[];
  readonly teams: readonly { readonly id: string; readonly classId: string; readonly name: string; readonly club: string | null;
    readonly runners: readonly { readonly leg: number; readonly givenName: string | null; readonly familyName: string | null;
      readonly club: string | null; readonly cardNumber: string | null }[]; readonly feeIds?: readonly string[] }[];
  /**
   * Tävlingens avgifter (`/api/entryfees/events/{id}`). Saknas = inte hämtade (projektion från före avgifterna, eller Eventor
   * svarade inte på avgiftslistan, se `entryFeesUnavailable`); då ändrar uppdateringen inga avgifter.
   */
  readonly entryFees?: readonly EventorEntryFee[];
  readonly entryFeesUnavailable?: true;
}

export interface CourseFileProjection {
  readonly kind: "COURSE_FILE";
  /** Steg 47: `legAssignments` (AllowedOnLeg) och steg 49: `controlPositions` saknas i projektioner sparade före stegen. */
  readonly data: Omit<CourseDataImport, "kind" | "legAssignments" | "controlPositions"> &
    Partial<Pick<CourseDataImport, "legAssignments" | "controlPositions">> & {
      /** ADR-0198: projektionen kommer från banläggningen, så en bana utan `excludedVariants` har inga bortval. */
      readonly fromCourseSetting?: true;
      /**
       * Rogaining (ägaren 2026-11-03): kontrollernas poäng ur banläggningen (null = förvalet, kodens tiotal). Bara när
       * banläggningen förs över till en rogaining; en IOF-fil ger dem inte.
       */
      readonly controlPoints?: readonly { readonly code: number; readonly points: number | null }[];
      /**
       * ADR-0175, tillägg 2026-11-21 (b): grenarnas bokstäver per gafflad bana ur banläggningen (`course` = banläggningens
       * bana, `letters` = gren → bokstav) och översättningen sedan förra överföringen (gammal bokstav → ny, null = grenen
       * finns inte kvar).
       */
      readonly forkLetters?: readonly { readonly courseExternalId: string; readonly course: string;
        readonly letters: Readonly<Record<string, string>>; readonly renames?: Readonly<Record<string, string | null>> }[];
    };
}

export type SourceProjection = EventorProjection | CourseFileProjection;

/** Tävlingens nuvarande läge, så mycket som skillnaderna behöver. */
export interface CurrentClass {
  readonly id: string; readonly name: string; readonly externalSource: string | null; readonly externalId: string | null;
  readonly courseId: string; readonly courseVersionId: string; readonly startRule: "FIXED" | "PUNCH";
  /** Döpt om här (migration 0099): namnet i källan; null = namnet följer källan. */
  readonly sourceName?: string | null | undefined;
  /** Antal sträckor; 0 för en individuell klass. */
  readonly legCount: number;
  /** Klassens deltagargräns (icke strukna); null eller saknas = ingen gräns. */
  readonly maxEntries?: number | null | undefined;
}
export interface CurrentEntry {
  readonly id: string; readonly classId: string; readonly givenName: string; readonly familyName: string;
  readonly organisationName: string | null; readonly externalSource: string | null; readonly externalId: string | null;
  readonly teamId: string | null; readonly relayLeg: number | null; readonly version: number;
  /** Den enda aktiva brickan, eller null. */
  readonly cardNumber: string | null;
  /** Löparens aktiva bricka har lästs av. */
  readonly readOut: boolean;
  /** Löparen har någon resultatrevision (avläsning eller beslut). */
  readonly hasResult: boolean;
  /** Senaste resultatet är "ej start" (redan struken). */
  readonly didNotStart: boolean;
  /**
   * ADR-0170 tillägg 2026-12-05: ej start som Eventor-uppdateringen satte (avanmäld, inget konto på revisionen). Saknas =
   * falskt (äldre tester).
   */
  readonly didNotStartFromSync?: boolean;
  /** Struken (`struck_at`), med avanmälans sort och källa om det var en avanmälan (migration 0158). Saknas = inte struken. */
  readonly struck?: boolean;
  readonly withdrawalKind?: "STRUCK" | "LATE" | null;
  readonly withdrawalSource?: "EVENTOR" | "MANUAL" | null;
  /** Den senast kopplade brickan (också en släppt koppling för en struken) och den tilldelade varianten. */
  readonly lastCardNumber?: string | null;
  readonly courseVariantCode?: string | null;
}
export interface CurrentTeam {
  readonly id: string; readonly classId: string; readonly name: string; readonly organisationName: string | null;
  readonly externalSource: string | null; readonly externalId: string | null;
}
export interface CurrentCourse {
  readonly id: string; readonly name: string; readonly externalSource: string | null; readonly externalId: string | null;
  readonly versionId: string; readonly version: number; readonly controlCodes: readonly number[];
  readonly variants: readonly { readonly code: string; readonly controlCodes: readonly number[] }[];
  /** ADR-0198: banversionens bortvalda varianter (från banläggningen). */
  readonly excludedVariants?: readonly { readonly code: string; readonly controlCodes: readonly number[] }[];
  /** ADR-0190: banans längd och stigning i tävlingen (null = saknas; utelämnat = jämförs inte). */
  readonly lengthMeters?: number | null;
  readonly climbMeters?: number | null;
}
export interface CurrentState {
  /** Kontrollernas sparade poäng (rogaining), kod → poäng; saknas en kod gäller förvalet. */
  readonly controlPoints?: ReadonlyMap<number, number> | undefined;
  readonly timeZone: string;
  readonly raceDate: string;
  /** ADR-0170 tillägg 2026-12-05: det ordinarie anmälningsstoppet som gäller (ifyllt eller förvalet). Saknas = förvalet räknas. */
  readonly entryDeadline?: { readonly at: string; readonly source: "SETTING" | "DEFAULT" } | null;
  readonly classes: readonly CurrentClass[];
  readonly entries: readonly CurrentEntry[];
  readonly teams: readonly CurrentTeam[];
  readonly courses: readonly CurrentCourse[];
}

/** Banan som Eventor-klasser får innan banfilen lästs in. Den har inga kontroller. */
export const PLACEHOLDER_COURSE = { externalSource: "otid", externalId: "ingen-bana", name: "Bana saknas" } as const;

export type ClassRef = { readonly existing: string } | { readonly newEventorClass: string };
export type CourseRef = { readonly existing: string } | { readonly newCourse: string };

export type EventorAction =
  | { readonly type: "CREATE_CLASS"; readonly eventorId: string; readonly name: string; readonly legCount: number }
  | { readonly type: "RENAME_CLASS"; readonly classId: string; readonly name: string }
  | { readonly type: "CREATE_ENTRY"; readonly eventorId: string; readonly classRef: ClassRef; readonly givenName: string;
      readonly familyName: string; readonly club: string | null; readonly cardNumber: string | null }
  | { readonly type: "UPDATE_ENTRY"; readonly entryId: string; readonly eventorId: string | null;
      readonly name?: { readonly givenName: string; readonly familyName: string }; readonly club?: string | null;
      readonly classRef?: ClassRef; readonly cardNumber?: string }
  /** ADR-0170 tillägg 2026-12-05: DNS = ej start (tävlingsdagen), STRIKE = stryks, LATE = återbud. Saknas = DNS. */
  | { readonly type: "WITHDRAW"; readonly entryIds: readonly string[]; readonly outcome?: "DNS" | "STRIKE" | "LATE" }
  /** Anmäld igen i Eventor: ta bort strykningen och/eller ej start från avanmälan. */
  | { readonly type: "RESTORE_ENTRY"; readonly entryId: string; readonly cardNumber: string | null; readonly clearDidNotStart: boolean }
  | { readonly type: "CREATE_TEAM"; readonly eventorId: string; readonly classRef: ClassRef; readonly name: string;
      readonly club: string | null; readonly runners: EventorProjection["teams"][number]["runners"] }
  | { readonly type: "UPDATE_TEAM"; readonly teamId: string; readonly name?: string; readonly club?: string | null }
  | { readonly type: "NONE" };

export type CourseFileAction =
  | { readonly type: "CREATE_COURSE"; readonly externalId: string; readonly name: string; readonly controlCodes: readonly number[];
      readonly variants: readonly { readonly code: string; readonly controlCodes: readonly number[] }[];
      /** ADR-0198: bortvalda varianter ur banläggningen. */
      readonly excludedVariants?: readonly { readonly code: string; readonly controlCodes: readonly number[] }[] | undefined }
  | { readonly type: "CHANGE_COURSE"; readonly courseId: string; readonly controlCodes: readonly number[];
      readonly variants: readonly { readonly code: string; readonly controlCodes: readonly number[] }[];
      /** ADR-0198: bortvalda varianter ur banläggningen. */
      readonly excludedVariants?: readonly { readonly code: string; readonly controlCodes: readonly number[] }[] | undefined;
      /**
       * ADR-0175, tillägg 2026-11-21 (b): tävlingens koder som byter kod (gammal → ny, null = varianten finns inte kvar), ur
       * banläggningens översättning. Saknas = koderna betyder samma som förut.
       */
      readonly codeRenames?: Readonly<Record<string, string | null>> | undefined }
  /** ADR-0190: bara längden eller stigningen ändrad (inga resultat räknas om). */
  | { readonly type: "SET_COURSE_MEASURES"; readonly courseId: string }
  /** Rogaining: kontrollens poäng ur banläggningen (null = förvalet). */
  | { readonly type: "SET_CONTROL_POINTS"; readonly code: number; readonly points: number | null }
  | { readonly type: "CREATE_CLASS"; readonly externalId: string; readonly name: string; readonly courseRef: CourseRef }
  | { readonly type: "CHANGE_CLASS_COURSE"; readonly classId: string; readonly courseRef: CourseRef }
  | { readonly type: "NONE" };

export interface PlannedRow<A> { readonly row: SyncRow; readonly action: A }

/** Det som skillnaden ger: raderna, länkar som görs tyst (matchning på namn av klass eller bana) och antal oförändrade. */
export interface SourceDiff<A> {
  readonly rows: readonly PlannedRow<A>[];
  readonly links: readonly { readonly id: string; readonly externalId: string }[];
  readonly unchanged: number;
}

/** Kort, stabilt rad-id av radens identitet. */
export function rowId(key: string): string {
  return `r${sha256Hex(key).slice(0, 12)}`;
}

/** Jämförelse av namn, klubbar och klasser: blanksteg och skiftläge spelar ingen roll. */
export function normalized(value: string | null | undefined): string {
  return (value ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("sv-SE");
}

export function fullName(givenName: string | null, familyName: string | null): string {
  return [givenName, familyName].filter(Boolean).join(" ");
}

export function row(input: Omit<SyncRow, "id" | "matchedByName" | "readOut" | "optional" | "note" | "context" | "changes"> &
  Partial<Pick<SyncRow, "matchedByName" | "readOut" | "optional" | "note" | "context" | "changes">> & { key: string }): SyncRow {
  const { key, ...rest } = input;
  return { id: rowId(key), context: null, changes: [], matchedByName: false, readOut: false, optional: true, note: null, ...rest };
}

export function sameCodes(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((code, index) => code === right[index]);
}
