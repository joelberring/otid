/**
 * Steg 64 (ADR-0183): utskriftsprofilen. Kartans färger rättas för en skrivare eller ett tryckeri utan OCAD och utan
 * att kartfilen sparas om: profilen gäller bara utskriften (macpurplepens integritetsregel). Formatet är versionerat
 * (`schemaVersion`); en okänd version avvisas i stället för att tolkas med dagens antaganden. Förhandskontrollen följer
 * macpurplepens ColorPreflight.cs och de inbyggda BL-profilerna dess PrintProfiles.cs (BSD, Purple Pen Next); reglerna
 * ändrar ingenting, de ger en rapport med information, varningar och blockerande fel.
 */
import type { ColorUsage, MapColor } from "@o-tid/map-file";
import { decisionFor, type ColorDecision } from "./color-match";
import { referencePreflight } from "./color-preflight-reference";
import { BL_FOREST_2026_11_02, BL_SPRINT_2026_11_02, referenceRow, type ReferenceColor, type ReferenceTable } from "./print-reference";
import { validatePrintSymbolOverrides, type PrintSymbolOverride } from "./print-symbols";
import { CourseSettingEditError } from "./types";

export const PRINT_PROFILE_SCHEMA_VERSION = 1;

/** CMYK i procent 0–100 (som OCAD och tryckeriernas tabeller). */
export interface Cmyk100 { readonly c: number; readonly m: number; readonly y: number; readonly k: number }

/** Vilka kartfärger en rad gäller: OCAD-id, exakt namn eller del av namnet (skiftlägesokänsligt, "grön|green"). */
export interface ColorMatch {
  readonly ocadIds?: readonly number[] | undefined;
  readonly names?: readonly string[] | undefined;
  readonly namePattern?: string | undefined;
}

/** Ändringen av matchade kartfärger vid utskrift. `lighten` −100…100: positivt ljusare, negativt mörkare. */
export interface MapColorSetting {
  readonly match: ColorMatch;
  readonly hidden?: boolean | undefined;
  readonly lighten?: number | undefined;
  readonly cmyk?: Cmyk100 | undefined;
  /** Dekorfärg med eller utan övertryck (steg 65 skriver den som egen separation); `null` = stäng av filens dekorfärg uttryckligen. */
  readonly spot?: { readonly name: string; readonly overprint: boolean } | null | undefined;
}

/** En regel i förhandskontrollen (macpurplepens PrintProfileColorRule). */
export interface PreflightRule {
  readonly id: string;
  readonly name: string;
  readonly match: ColorMatch;
  readonly cmyk: Cmyk100;
  readonly overprint: boolean;
  /** Regler som färgen ska ligga under respektive över i kartans färgordning. */
  readonly below?: readonly string[] | undefined;
  readonly above?: readonly string[] | undefined;
}

export interface PrintProfile {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly description?: string | undefined;
  /** Varifrån värdena kommer (t.ex. tryckeriets färgtabell och datum). */
  readonly source?: string | undefined;
  /** Källans adress och datum då den kontrollerades (BL-profilerna). */
  readonly sourceUrl?: string | undefined;
  readonly sourceDate?: string | undefined;
  /**
   * Banans färg: CMYK, dekorfärgens namn och övertryck. `process` = banan som CMYK-processfärg i PDF:en i stället för en
   * egen dekorfärg (BL:s tabeller anger bara CMYK).
   */
  readonly course: { readonly cmyk: Cmyk100; readonly spotName: string; readonly overprint: boolean; readonly process?: boolean | undefined };
  /** Tryckeriets färgtabell (BL-profilerna); kopian i tävlingen behåller tabellen den godkändes mot. */
  readonly reference?: ReferenceTable | undefined;
  /** Det godkända förslaget: kartfärg för kartfärg vilken rad i `reference` som gäller (eller filens färg). */
  readonly colorDecisions?: readonly ColorDecision[] | undefined;
  /**
   * Banan överst (Purple Pens sätt) eller i normens färgordning (`REFERENCE`, ADR-0211 beslut 3: undre lila under 100 %
   * svart, brunt och blått, övre lila överst). Namnet är kvar från BL-tabellens ordning, som normen nu ersätter.
   */
  readonly courseLayer?: "TOP" | "REFERENCE" | undefined;
  /** Normen för färgordningen; saknas = känns igen ur kartan (`detectPressNorm`). */
  readonly pressNorm?: "ISOM" | "ISSPROM" | undefined;
  /**
   * "Kontrollnummer och texter överst" i ISOM (i övre lila som i sprint); saknas = på (2026-11-30, ADR-0215), `false` = undre lila
   * som i bilagan. ISSprOM har dem alltid överst. Läs med `numbersOnTopOf`.
   */
  readonly numbersOnTop?: boolean | undefined;
  /**
   * "Passager överst" i ISOM (ADR-0215, tillägg 2026-12-02): passagens bågar (kontrollslaget passage och specialobjektet «valfri
   * passage») i övre lila; saknas = på, `false` = undre lila som i bilagan. ISSprOM har dem alltid i undre lila. Läs med
   * `passagesOnTopOf`.
   */
  readonly passagesOnTop?: boolean | undefined;
  /**
   * Banans sida per kartfärg (ADR-0215, tillägg 2026-12-02), nycklat på OCAD-färgens id: över eller under banans undre lila i
   * normens färgordning, i stället för det `pressOrder` ger. Saknas en färg gäller förvalet. Bara med `courseLayer: "REFERENCE"`.
   * Läs med `courseSidesOf`.
   */
  readonly courseSides?: Readonly<Record<number, CourseSide>> | undefined;
  /**
   * Vit kant runt kontrollnumren (ägaren 2026-12-01, som Condes «White outline on control numbers»): kantens bredd på papperet
   * i mm (0,05–1). Numret ritas först i vitt med en linje av dubbla bredden och rund hörnfog, direkt under den lila siffran i
   * samma lager. Saknas eller 0 = ingen kant. Läs med `numberOutlineOf`.
   */
  readonly numberOutlineMm?: number | undefined;
  /** PDF:en för tryck i CMYK utan dekorfärger (BL); förval = kartans dekorfärger som i filen. */
  readonly processColors?: boolean | undefined;
  /** Den inbyggda profil som kopian bygger på. */
  readonly basedOn?: string | undefined;
  /** Kartans färger vid utskrift; den första raden som matchar en färg gäller. */
  readonly mapColors: readonly MapColorSetting[];
  readonly rules: readonly PreflightRule[];
  /** Tryckläget steg 2: kartsymbolernas mått vid utskrift (bara ritningen, aldrig utläggningen; `print-symbols.ts`). */
  readonly symbols?: readonly PrintSymbolOverride[] | undefined;
  /**
   * Tryckläget steg 2b: papperet. Procentenheter per kanal (−30…30) som läggs på alla kartans färger och banan när de ritas,
   * klippt till 0–100 (t.ex. Teslin med gul grundton: något mindre gult). Bara kanaler som redan trycks i färgen (> 0 %)
   * ändras: vitt och kanaler på 0 % förblir 0. Förhandskontrollen och färgordningen räknar utan den.
   */
  readonly paper?: PaperAdjust | undefined;
  /**
   * Tryckläget steg 2b: banans linjer och ringar ritas med den här faktorn på linjebredden (0,5–2). Bara ritningen: ringarnas
   * diameter, siffrorna och utläggningen (sträckornas ändar, ringavbrott, nummerplacering) räknas med banläggningens mått.
   */
  readonly courseLineScale?: number | undefined;
  /** Vad trycket kräver (blockerar i rapporten tills steg 65 kan det). */
  readonly requirements: { readonly pdfX: boolean; readonly icc: boolean; readonly trueOverprint: boolean };
}

/** Kartfärgens plats mot banans undre lila. */
export type CourseSide = "OVER" | "UNDER";
/** Högst så många egna val av banans sida (en per kartfärg). */
export const COURSE_SIDES_LIMIT = 500;

/** Papperets justering: procentenheter per kanal, −30…30. */
export interface PaperAdjust { readonly c: number; readonly m: number; readonly y: number; readonly k: number }
export const PAPER_ADJUST_LIMIT = 30;
export const COURSE_LINE_SCALE_LIMITS = { min: 0.5, max: 2 } as const;
/** Den vita kanten runt kontrollnumren: mm på papperet (förval 0,2 när den slås på). */
export const NUMBER_OUTLINE_LIMITS = { min: 0.05, max: 1, initial: 0.2 } as const;

/** Den vita kantens bredd på papperet i mm; 0 = ingen kant. */
export const numberOutlineOf = (profile: Pick<PrintProfile, "numberOutlineMm"> | undefined): number => {
  const value = profile?.numberOutlineMm;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
};

/** "Kontrollnummer och texter överst": på om inget annat valts (ADR-0215, tillägg 2026-11-30); bara uttryckligt `false` stänger av. */
export const numbersOnTopOf = (profile: Pick<PrintProfile, "numbersOnTop"> | undefined): boolean => profile?.numbersOnTop !== false;

/** "Passager överst": på om inget annat valts (ADR-0215, tillägg 2026-12-02); bara uttryckligt `false` stänger av. */
export const passagesOnTopOf = (profile: Pick<PrintProfile, "passagesOnTop"> | undefined): boolean => profile?.passagesOnTop !== false;

/** Profilens egna val av banans sida som karta OCAD-id → sida (tom = förvalet för alla). */
export function courseSidesOf(profile: Pick<PrintProfile, "courseSides"> | undefined): ReadonlyMap<number, CourseSide> {
  const out = new Map<number, CourseSide>();
  for (const [key, side] of Object.entries(profile?.courseSides ?? {})) if (side === "OVER" || side === "UNDER") out.set(Number(key), side);
  return out;
}

/** Har papperet någon justering? */
export const hasPaperAdjust = (paper: PaperAdjust | undefined): paper is PaperAdjust =>
  paper !== undefined && (paper.c !== 0 || paper.m !== 0 || paper.y !== 0 || paper.k !== 0);
/**
 * CMYK i procent med papperets justering, bara på kanaler som redan trycks (> 0 %), klippt till 0–100 (tre decimaler).
 * En kanal på 0 % får aldrig färg (K100-svart blir inte två plåtar) och vitt förblir vitt.
 */
export function withPaper(cmyk: Cmyk100, paper: PaperAdjust | undefined): Cmyk100 {
  if (!hasPaperAdjust(paper)) return cmyk;
  const add = (value: number, delta: number) => value > 0 ? Math.round(Math.max(0, Math.min(100, value + delta)) * 1000) / 1000 : value;
  return { c: add(cmyk.c, paper.c), m: add(cmyk.m, paper.m), y: add(cmyk.y, paper.y), k: add(cmyk.k, paper.k) };
}

/** Purple Pens lila (CourseAppearance: 20/100/0/0) som dekorfärg med övertryck. */
export const PURPLE_PEN_COURSE = { cmyk: { c: 20, m: 100, y: 0, k: 0 }, spotName: "Purple", overprint: true } as const;

const NO_REQUIREMENTS = { pdfX: false, icc: false, trueOverprint: false } as const;

/**
 * En inbyggd profil ur en tryckeritabell (BL skog, BL sprint): banans violett med tabellens CMYK som processfärg utan
 * övertryck, banan i tabellens färgordning, kartan i CMYK och tabellen med källa. Kartans färger ändras först när
 * arrangören godkänt förslaget (`colorDecisions` i tävlingens kopia).
 */
export function referencePrintProfile(table: ReferenceTable, name: string): PrintProfile {
  const course = referenceRow(table, table.courseRow);
  if (!course?.cmyk) throw new Error(`Tabellen ${table.family} saknar banans färg`);
  return {
    schemaVersion: 1, id: `${table.family}-${table.version}`, name,
    description: `${table.title}, kontrollerad ${table.sourceDate}${table.effectiveFrom ? `, gäller från ${table.effectiveFrom}` : ""}. Fyll i från BL under Färger för tryck innan PDF:en skapas.`,
    source: `${table.title} (${table.sourceDate})`, sourceUrl: table.sourceUrl, sourceDate: table.sourceDate,
    course: { cmyk: course.cmyk, spotName: course.name, overprint: false, process: true },
    mapColors: [], rules: [], requirements: NO_REQUIREMENTS,
    reference: table, courseLayer: "REFERENCE", processColors: true
  };
}
const rule = (id: string, name: string, cmyk: [number, number, number, number], match: ColorMatch, extra: Partial<PreflightRule> = {}): PreflightRule =>
  ({ id, name, match, cmyk: { c: cmyk[0], m: cmyk[1], y: cmyk[2], k: cmyk[3] }, overprint: false, ...extra });
const named = (name: string, ocadIds: number[] = []) => ({ names: [name], ...(ocadIds.length > 0 ? { ocadIds } : {}) });

/**
 * Förvalet (ADR-0215 beslut 1): kartans egna färger i normens färgordning (ADR-0211 beslut 3, 11 och 12), utan att någon
 * gör något. Gäller en tävling som inte har valt någon profil; en tävling som valt en (`printProfileId`) behåller den.
 */
export const MAP_OWN_PRINT_PROFILE_ID = "map-own";

/** Färdiga profiler: kartans egna färger (förval), som i filen, kontorsskrivare och BL Idrottsservice skog och sprint (ur macpurplepen). */
export const BUILT_IN_PRINT_PROFILES: readonly PrintProfile[] = [
  {
    schemaVersion: 1, id: MAP_OWN_PRINT_PROFILE_ID, name: "Kartans egna färger",
    description: "Kartans färger som i kartfilen i normens färgordning (skog eller sprint ur kartan); banan i Purple Pens lila med övertryck.",
    course: PURPLE_PEN_COURSE, mapColors: [], rules: [], requirements: NO_REQUIREMENTS, courseLayer: "REFERENCE"
  },
  {
    schemaVersion: 1, id: "as-file", name: "Tryckeri (som i filen)", description: "Kartans färger som i kartfilen; banan i Purple Pens lila med övertryck.",
    course: PURPLE_PEN_COURSE, mapColors: [], rules: [], requirements: NO_REQUIREMENTS
  },
  {
    schemaVersion: 1, id: "office", name: "Kontorsskrivare (ljusare grönt)",
    description: "Kontorsskrivare trycker grönt och gult för mörkt: gröna ytor 30 % ljusare, gula 15 %.",
    course: { cmyk: { c: 20, m: 100, y: 0, k: 0 }, spotName: "Purple", overprint: false },
    courseLayer: "REFERENCE",
    mapColors: [
      { match: { namePattern: "^(?!.*(\\boliv|\\bmörk|\\bdark|\\bpunkt|\\bpoint|\\bsvart|\\bblack|\\bvit|\\bwhite|tomt|\\bgul|\\byellow|\\bskid|\\bski)).*(grön|green)" }, lighten: 30 },
      { match: { namePattern: "^(?!.*(\\bvit|\\bwhite|\\boliv|tomt|\\bgrön|\\bgreen|\\bpunkt|\\bpoint|\\bsvart|\\bblack)).*(gul|yellow)" }, lighten: 15 }
    ],
    rules: [], requirements: NO_REQUIREMENTS
  },
  {
    schemaVersion: 1, id: "bl-forest-2026-08-27", name: "BL skog", source: "BL Idrottsservice, färginställningar kartnormen (2026-08-27)",
    course: { cmyk: { c: 35, m: 95, y: 0, k: 0 }, spotName: "Violett transparent", overprint: true },
    mapColors: [],
    rules: [
      rule("violet-opaque", "Violett", [35, 95, 0, 0], named("Violett", [50])),
      rule("black", "Svart", [0, 0, 0, 100], named("Svart")),
      rule("road-fill", "Vägfyllning", [0, 28, 45, 12], named("Vägfyllning")),
      rule("blue-line-point", "Blå linje och punkt", [100, 0, 0, 0], named("Blå linje och punkt")),
      rule("brown-contours", "Brun för höjdkurvor mm", [0, 75, 100, 33], named("Brun för höjdkurvor mm")),
      rule("violet-transparent", "Violett transparent", [35, 95, 0, 0], named("Violett transparent", [52]),
        { overprint: true, below: ["brown-contours", "black", "blue-area"], above: ["blue-70", "blue-50"] }),
      rule("blue-area", "Blå yta", [100, 0, 0, 0], named("Blå yta")),
      rule("blue-70", "Blå 70%", [70, 0, 0, 0], named("Blå 70%")),
      rule("blue-50", "Blå 50%", [50, 0, 0, 0], named("Blå 50%")),
      rule("green-100", "Grön 100%", [76, 0, 91, 0], named("Grön 100%")),
      rule("green-60", "Grön 60%", [44, 0, 54, 0], named("Grön 60%")),
      rule("green-30", "Grön 30%", [20, 0, 26, 0], named("Grön 30%")),
      rule("yellow-100", "Gul 100%", [0, 27, 94, 0], named("Gul 100%")),
      rule("yellow-50", "Gul 50%", [0, 20, 44, 0], named("Gul 50%"))
    ],
    requirements: NO_REQUIREMENTS
  },
  {
    schemaVersion: 1, id: "bl-sprint-2025-05-01", name: "BL sprint", source: "BL Idrottsservice, färginställning sprintnormen (2025-05-01)",
    course: { cmyk: { c: 35, m: 100, y: 0, k: 0 }, spotName: "Violett (kontrollringar mm)", overprint: true },
    mapColors: [],
    rules: [
      rule("black", "Svart", [0, 0, 0, 100], named("Svart")),
      rule("blue", "Blå", [100, 0, 0, 0], named("Blå")),
      rule("brown", "Brun", [0, 80, 100, 25], named("Brun")),
      rule("course-violet", "Violett (kontrollringar mm)", [35, 100, 0, 0], named("Violett (kontrollringar mm)"), { overprint: true }),
      rule("green-area", "Grön (ytor)", [74, 0, 91, 0], named("Grön (ytor)")),
      rule("green-60", "Grön 60%", [42, 0, 54, 0], named("Grön 60%")),
      rule("green-30", "Grön 30%", [21, 0, 26, 0], named("Grön 30%")),
      rule("yellow", "Gul", [0, 28, 95, 0], named("Gul")),
      rule("yellow-50", "Gul 50%", [0, 21, 44, 0], named("Gul 50%"))
    ],
    requirements: NO_REQUIREMENTS
  },
  referencePrintProfile(BL_FOREST_2026_11_02, "BL skog"),
  referencePrintProfile(BL_SPRINT_2026_11_02, "BL sprint")
];

/**
 * Inbyggda profiler som ersatts av en nyare version. De finns kvar oförändrade (en tävling kan ha valt dem) men visas
 * bara i valet när de redan är valda. En ny BL-tabell = en ny rad här och en ny profil ovan; den gamla ändras aldrig.
 */
export const SUPERSEDED_PRINT_PROFILES: Readonly<Record<string, string>> = {
  "bl-forest-2026-08-27": "bl-forest-2026-11-02",
  "bl-sprint-2025-05-01": "bl-sprint-2026-11-02"
};

/** Den senaste inbyggda versionen av en profil (sig själv om den inte ersatts). */
export function latestPrintProfileId(id: string): string {
  let current = id;
  for (let step = 0; step < 20 && SUPERSEDED_PRINT_PROFILES[current]; step += 1) current = SUPERSEDED_PRINT_PROFILES[current]!;
  return current;
}

const invalid = (message: string) => new CourseSettingEditError("INVALID", `Utskriftsprofilen: ${message}`);
const percent = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
const isCmyk = (value: unknown): value is Cmyk100 => typeof value === "object" && value !== null
  && ["c", "m", "y", "k"].every(key => percent((value as Record<string, unknown>)[key]));

function checkMatch(match: unknown, where: string): void {
  if (typeof match !== "object" || match === null) throw invalid(`${where} saknar vilka färger den gäller`);
  const { ocadIds, names, namePattern } = match as ColorMatch;
  if (ocadIds !== undefined && !(Array.isArray(ocadIds) && ocadIds.every(id => Number.isInteger(id)))) throw invalid(`${where}: OCAD-id är inte heltal`);
  if (names !== undefined && !(Array.isArray(names) && names.every(name => typeof name === "string"))) throw invalid(`${where}: namnen är inte text`);
  if (namePattern !== undefined) {
    if (typeof namePattern !== "string" || namePattern.length > 200) throw invalid(`${where}: mönstret är inte text`);
    try { new RegExp(namePattern, "i"); } catch { throw invalid(`${where}: mönstret går inte att läsa`); }
  }
}

/** Kontrollerar en profil (ur JSON eller en ändring). Okänd `schemaVersion` avvisas. */
export function validatePrintProfile(value: unknown): PrintProfile {
  if (typeof value !== "object" || value === null) throw invalid("inte ett objekt");
  const profile = value as PrintProfile;
  if (profile.schemaVersion !== PRINT_PROFILE_SCHEMA_VERSION) throw invalid(`schemaVersion ${String(profile.schemaVersion)} stöds inte`);
  if (typeof profile.id !== "string" || profile.id === "" || typeof profile.name !== "string" || profile.name.trim() === "") throw invalid("saknar id eller namn");
  if (profile.id.length > 64) throw invalid("id får vara högst 64 tecken");
  if (!profile.course || !isCmyk(profile.course.cmyk) || typeof profile.course.spotName !== "string" || typeof profile.course.overprint !== "boolean") {
    throw invalid("banans färg är inte CMYK 0–100 med dekorfärg och övertryck");
  }
  if (!Array.isArray(profile.mapColors) || profile.mapColors.length > 500) throw invalid("kartans färger saknas");
  (profile.mapColors as readonly MapColorSetting[]).forEach((setting, index) => {
    checkMatch(setting.match, `rad ${index + 1}`);
    if (setting.hidden !== undefined && typeof setting.hidden !== "boolean") throw invalid(`rad ${index + 1}: dold anges som ja eller nej`);
    if (setting.lighten !== undefined && !(Number.isFinite(setting.lighten) && Math.abs(setting.lighten) <= 100)) throw invalid(`rad ${index + 1}: ljusare −100…100`);
    if (setting.cmyk !== undefined && !isCmyk(setting.cmyk)) throw invalid(`rad ${index + 1}: CMYK 0–100`);
    if (setting.spot !== undefined && setting.spot !== null && (typeof setting.spot !== "object" || typeof setting.spot.name !== "string" || typeof setting.spot.overprint !== "boolean")) {
      throw invalid(`rad ${index + 1}: dekorfärgen`);
    }
  });
  if (!Array.isArray(profile.rules) || profile.rules.length > 500) throw invalid("reglerna saknas");
  for (const item of profile.rules as readonly PreflightRule[]) {
    if (typeof item.id !== "string" || !isCmyk(item.cmyk) || typeof item.overprint !== "boolean") throw invalid(`regeln ${String(item.id)}`);
    checkMatch(item.match, `regeln ${item.id}`);
  }
  if (!profile.requirements || typeof profile.requirements.pdfX !== "boolean") throw invalid("kraven saknas");
  if (profile.course.process !== undefined && typeof profile.course.process !== "boolean") throw invalid("banans processfärg");
  if (profile.courseLayer !== undefined && profile.courseLayer !== "TOP" && profile.courseLayer !== "REFERENCE") throw invalid("banans lager är TOP eller REFERENCE");
  if (profile.processColors !== undefined && typeof profile.processColors !== "boolean") throw invalid("processfärgerna");
  if (profile.pressNorm !== undefined && profile.pressNorm !== "ISOM" && profile.pressNorm !== "ISSPROM") throw invalid("normen är ISOM eller ISSPROM");
  if (profile.numbersOnTop !== undefined && typeof profile.numbersOnTop !== "boolean") throw invalid("nummer överst anges som ja eller nej");
  if (profile.passagesOnTop !== undefined && typeof profile.passagesOnTop !== "boolean") throw invalid("passager överst anges som ja eller nej");
  if (profile.courseSides !== undefined) checkCourseSides(profile.courseSides);
  if (profile.numberOutlineMm !== undefined) {
    const value = profile.numberOutlineMm as unknown;
    if (typeof value !== "number" || !Number.isFinite(value) || (value !== 0 && (value < NUMBER_OUTLINE_LIMITS.min - 1e-9 || value > NUMBER_OUTLINE_LIMITS.max + 1e-9))
      || Math.abs(Math.round(value * 100) - value * 100) > 1e-6) {
      throw invalid(`den vita kanten runt numren: ${NUMBER_OUTLINE_LIMITS.min}–${NUMBER_OUTLINE_LIMITS.max} mm med högst två decimaler (0 = ingen)`);
    }
  }
  if (profile.reference !== undefined) checkReference(profile.reference);
  if (profile.symbols !== undefined) validatePrintSymbolOverrides(profile.symbols);
  if (profile.paper !== undefined) {
    const paper = profile.paper as unknown;
    const ok = typeof paper === "object" && paper !== null && Object.keys(paper).length === 4 && ["c", "m", "y", "k"].every(key => {
      const value = (paper as Record<string, unknown>)[key];
      return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= PAPER_ADJUST_LIMIT && Math.abs(Math.round(value * 10) - value * 10) < 1e-6;
    });
    if (!ok) throw invalid(`papperet: procentenheter −${PAPER_ADJUST_LIMIT}…${PAPER_ADJUST_LIMIT} per kanal med högst en decimal`);
  }
  if (profile.courseLineScale !== undefined) {
    const value = profile.courseLineScale as unknown;
    if (typeof value !== "number" || !Number.isFinite(value) || value < COURSE_LINE_SCALE_LIMITS.min || value > COURSE_LINE_SCALE_LIMITS.max
      || Math.abs(Math.round(value * 1000) - value * 1000) > 1e-6) {
      throw invalid(`banans linjebredd: faktor ${COURSE_LINE_SCALE_LIMITS.min}–${COURSE_LINE_SCALE_LIMITS.max} med högst tre decimaler`);
    }
  }
  if (profile.colorDecisions !== undefined) {
    if (!Array.isArray(profile.colorDecisions) || profile.colorDecisions.length > 500) throw invalid("besluten är inte en lista");
    for (const decision of profile.colorDecisions as readonly ColorDecision[]) {
      if (!Number.isInteger(decision.ocadId) || typeof decision.name !== "string" || !isCmyk(decision.cmyk)) throw invalid("ett beslut saknar färg");
      if (decision.row !== null && (typeof decision.row !== "string" || !profile.reference || !referenceRow(profile.reference, decision.row))) {
        throw invalid(`beslutet för ${decision.name} pekar på en rad som inte finns`);
      }
    }
  }
  return profile;
}

/** Banans sida per kartfärg: ett objekt med OCAD-id (heltal) som nycklar och OVER eller UNDER som värden. */
function checkCourseSides(value: unknown): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid("banans sida per färg är inte ett objekt");
  const entries = Object.entries(value);
  if (entries.length > COURSE_SIDES_LIMIT) throw invalid(`banans sida: högst ${COURSE_SIDES_LIMIT} färger`);
  for (const [key, side] of entries) {
    if (!/^-?\d{1,7}$/.test(key)) throw invalid(`banans sida: ${key} är inget OCAD-id`);
    if (side !== "OVER" && side !== "UNDER") throw invalid(`banans sida för färg ${key} är OVER eller UNDER`);
  }
}

function checkReference(table: ReferenceTable): void {
  // Array.isArray på en typad lista ger `any`; kontrollen görs på värdet som okänt.
  const list = (value: unknown): boolean => Array.isArray(value);
  if (typeof table !== "object" || table === null || typeof table.family !== "string" || typeof table.version !== "string" || typeof table.sourceUrl !== "string"
    || typeof table.sourceDate !== "string" || !list(table.rows) || table.rows.length === 0 || table.rows.length > 200) throw invalid("tabellen saknar källa eller rader");
  const ids = new Set<string>();
  const rows: readonly ReferenceColor[] = table.rows;
  for (const item of rows) {
    if (typeof item.id !== "string" || ids.has(item.id) || typeof item.name !== "string" || !Number.isInteger(item.row)) throw invalid("en rad i tabellen saknar id, namn eller plats");
    if (item.cmyk !== null && !isCmyk(item.cmyk)) throw invalid(`raden ${item.name}: CMYK 0–100`);
    ids.add(item.id);
  }
  if (!ids.has(table.courseRow)) throw invalid("tabellen saknar banans rad");
  const below: readonly string[] = table.courseBelow, above: readonly string[] = table.courseAbove;
  if (!list(below) || !list(above) || ![...below, ...above].every(id => ids.has(id))) {
    throw invalid("ordningsreglerna pekar på rader som inte finns");
  }
  if (!list(table.notes)) throw invalid("tabellens upplysningar");
}

/** En profil ur JSON (export/import mellan tävlingar). */
export function parsePrintProfile(json: string): PrintProfile {
  let value: unknown;
  try { value = JSON.parse(json); } catch { throw invalid("inte JSON"); }
  return validatePrintProfile(value);
}

/** Kartans färg som förhandskontrollen ser den: OCAD-id, namn, CMYK i procent, övertryck och ordning (0 = underst). */
export interface SourceMapColor { readonly ocadId: number; readonly name: string; readonly cmyk: Cmyk100; readonly overprint: boolean; readonly drawOrder: number;
  /** Användningen ur kartfilen (`colorUsage`); saknas när den inte är känd eller färgen inte används. */
  readonly usage?: ColorUsage | undefined }

/** Kartfilens färger i ritordning (underst först, som `drawMap` ritar dem), med användningen när den är känd. */
export function sourceMapColors(colors: readonly Pick<MapColor, "id" | "name" | "rank" | "cmyk" | "spot" | "overprint">[],
  usage?: ReadonlyMap<number, ColorUsage>): SourceMapColor[] {
  const order = [...colors].sort((left, right) => right.rank - left.rank || left.id - right.id);
  const round = (value: number) => Math.round(value * 100_000) / 1000;
  return order.map((color, drawOrder) => {
    const used = usage?.get(color.id);
    return { ocadId: color.id, name: color.name, cmyk: { c: round(color.cmyk.c), m: round(color.cmyk.m), y: round(color.cmyk.y), k: round(color.cmyk.k) },
      overprint: color.overprint ?? color.spot?.overprint ?? false, drawOrder, ...(used ? { usage: used } : {}) };
  });
}

function matches(match: ColorMatch, color: { ocadId: number; name: string }): boolean {
  if (match.ocadIds?.includes(color.ocadId)) return true;
  if (match.names?.some(name => name.toLowerCase() === color.name.toLowerCase())) return true;
  return match.namePattern !== undefined && new RegExp(match.namePattern, "i").test(color.name);
}

/**
 * Justeringen per kartfärg (id) för `drawMap` och PDF:en: dold, CMYK 0–1, ljusare (andel), dekorfärg (`null` = av) och papperet
 * (andelar −0,3…0,3 som läggs på sist, när färgen ritas i CMYK).
 */
export interface MapColorAdjust {
  readonly hidden?: boolean | undefined;
  readonly cmyk?: { c: number; m: number; y: number; k: number } | undefined;
  readonly lighten?: number | undefined;
  readonly paper?: { readonly c: number; readonly m: number; readonly y: number; readonly k: number } | undefined;
  readonly spot?: { readonly name: string; readonly overprint: boolean } | null | undefined;
}

const isSpecificMatch = (match: ColorMatch) => (match.ocadIds?.length ?? 0) > 0 || (match.names?.length ?? 0) > 0;
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const roundPercent = (value: number) => Math.round(value * 100_000) / 1000;

/**
 * Profilens ändringar av kartans färger; färger som ingen rad gäller är som i filen. Utgår från ett godkänt BL-beslut
 * (`colorDecisions`) och slår ihop fält från matchande rader i `mapColors` (specifika `ocadIds`/`names`-rader går före
 * `namePattern`-rader, och tidigare rader före senare inom samma grupp).
 */
export function mapColorAdjust(profile: PrintProfile | undefined, colors: readonly Pick<MapColor, "id" | "name">[]): Record<number, MapColorAdjust> {
  const out: Record<number, MapColorAdjust> = {};
  if (!profile) return out;
  const paper = hasPaperAdjust(profile.paper) ? { c: profile.paper.c / 100, m: profile.paper.m / 100, y: profile.paper.y / 100, k: profile.paper.k / 100 } : undefined;
  for (const color of colors) {
    let hidden: boolean | undefined;
    let cmyk: { c: number; m: number; y: number; k: number } | undefined;
    let lighten: number | undefined;
    let spot: { readonly name: string; readonly overprint: boolean } | null | undefined;
    if (profile.reference) {
      const decision = decisionFor(profile.colorDecisions, { ocadId: color.id, name: color.name });
      const target = decision?.row ? referenceRow(profile.reference, decision.row)?.cmyk : undefined;
      if (target) cmyk = { c: target.c / 100, m: target.m / 100, y: target.y / 100, k: target.k / 100 };
    }
    const matching = profile.mapColors.filter(item => matches(item.match, { ocadId: color.id, name: color.name }));
    const patterns = matching.filter(item => !isSpecificMatch(item.match)).reverse();
    const specifics = matching.filter(item => isSpecificMatch(item.match)).reverse();
    for (const setting of [...patterns, ...specifics]) {
      if (setting.hidden !== undefined) hidden = setting.hidden;
      if (setting.cmyk !== undefined) cmyk = { c: setting.cmyk.c / 100, m: setting.cmyk.m / 100, y: setting.cmyk.y / 100, k: setting.cmyk.k / 100 };
      if (setting.lighten !== undefined) lighten = setting.lighten / 100;
      if (setting.spot !== undefined) spot = setting.spot;
    }
    if (hidden || cmyk !== undefined || lighten !== undefined || spot !== undefined || paper) {
      out[color.id] = {
        ...(hidden ? { hidden: true } : {}),
        ...(cmyk !== undefined ? { cmyk } : {}),
        ...(lighten !== undefined ? { lighten } : {}),
        ...(spot !== undefined ? { spot } : {}),
        ...(paper ? { paper } : {})
      };
    }
  }
  return out;
}

/**
 * Kartfilens synliga färger i ritordning efter profilens justering (`mapColorAdjust`): dolda färger (`hidden: true`)
 * utelämnas, CMYK räknas efter egen CMYK / BL-beslut + `lighten`, och `overprint` speglar `adjust.spot`.
 */
export function effectiveSourceMapColors(
  colors: readonly Pick<MapColor, "id" | "name" | "rank" | "cmyk" | "spot" | "overprint">[],
  usage?: ReadonlyMap<number, ColorUsage>,
  adjust?: Readonly<Record<number, MapColorAdjust>>
): SourceMapColor[] {
  const order = [...colors]
    .sort((left, right) => right.rank - left.rank || left.id - right.id)
    .filter(color => !adjust?.[color.id]?.hidden);
  return order.map((color, drawOrder) => {
    const setting = adjust?.[color.id];
    const source = setting?.cmyk ?? color.cmyk;
    const amount = Math.max(-1, Math.min(1, Number.isFinite(setting?.lighten) ? setting!.lighten! : 0));
    const ink = (value: number) => roundPercent(clamp01(value * (1 - amount)));
    const overprint = setting?.spot === null ? false : setting?.spot ? setting.spot.overprint : (color.overprint ?? color.spot?.overprint ?? false);
    const used = usage?.get(color.id);
    return {
      ocadId: color.id,
      name: color.name,
      cmyk: { c: ink(source.c), m: ink(source.m), y: ink(source.y), k: ink(source.k) },
      overprint,
      drawOrder,
      ...(used ? { usage: used } : {})
    };
  });
}

export type PreflightSeverity = "INFO" | "WARNING" | "BLOCKING";
export type PreflightMatch = "NOT_PRESENT" | "MATCHED" | "NEEDS_CONFIRMATION" | "AMBIGUOUS";

export interface PreflightFinding { readonly severity: PreflightSeverity; readonly rule?: string | undefined; readonly text: string }
export interface PreflightRuleResult { readonly rule: string; readonly name: string; readonly status: PreflightMatch; readonly candidates: readonly SourceMapColor[];
  readonly confirmed: boolean }
export interface PreflightReport { readonly profile: string; readonly results: readonly PreflightRuleResult[]; readonly findings: readonly PreflightFinding[];
  readonly canPrint: boolean;
  /** Tryckeriprofilerna (BL): kartfärgerna som används men inte har ett godkänt beslut. */
  readonly unconfirmed?: readonly string[] | undefined }

/** Vad utskriften kan: webbläsarens utkast inget av det; PDF:en (steg 65) äkta övertryck men inte PDF/X och ICC (inte verifierat). */
export interface PrintCapabilities { readonly pdfX: boolean; readonly icc: boolean; readonly trueOverprint: boolean }
export const BROWSER_DRAFT_CAPABILITIES: PrintCapabilities = { pdfX: false, icc: false, trueOverprint: false };
/** Steg 65 (ADR-0184): PDF:en från `@o-tid/print-pdf`. PDF/X och ICC påstås inte förrän de är verifierade hos ett tryckeri. */
export const PDF_PRINT_CAPABILITIES: PrintCapabilities = { pdfX: false, icc: false, trueOverprint: true };

const sameCmyk = (a: Cmyk100, b: Cmyk100) => Math.abs(a.c - b.c) <= 0.01 && Math.abs(a.m - b.m) <= 0.01 && Math.abs(a.y - b.y) <= 0.01 && Math.abs(a.k - b.k) <= 0.01;
const hasInk = (cmyk: Cmyk100) => cmyk.c > 0.01 || cmyk.m > 0.01 || cmyk.y > 0.01 || cmyk.k > 0.01;
const cmykText = (cmyk: Cmyk100) => `${cmyk.c}/${cmyk.m}/${cmyk.y}/${cmyk.k}`;

/**
 * Förhandskontrollen (ColorPreflight.Analyze): varje regel matchas mot kartans färger på namn och OCAD-id (annars CMYK),
 * en delvis träff behöver bekräftas och flera träffar är tvetydiga (blockerande tills de bekräftas eller väljs). Avvikande
 * CMYK, saknat övertryck och fel ordning är varningar. Ändrar ingenting.
 */
export function colorPreflight(profile: PrintProfile, colors: readonly SourceMapColor[], capabilities: PrintCapabilities = BROWSER_DRAFT_CAPABILITIES,
  confirmed: ReadonlySet<string> = new Set()): PreflightReport {
  const findings: PreflightFinding[] = [];
  const need = (required: boolean, supported: boolean, text: string) => { if (required && !supported) findings.push({ severity: "BLOCKING", text }); };
  need(profile.requirements.pdfX, capabilities.pdfX, "Profilen kräver PDF/X med OutputIntent, som O-Tid inte kan ge än (inte verifierat).");
  need(profile.requirements.icc, capabilities.icc, "Profilen kräver en inbäddad ICC-profil, som O-Tid inte kan ge än (inte verifierat).");
  need(profile.requirements.trueOverprint, capabilities.trueOverprint, "Profilen kräver äkta övertryck, som bara PDF:en för tryck kan ge (inte webbläsarens utskrift).");
  if (profile.reference) {
    const reference = referencePreflight(profile, profile.reference, colors);
    findings.push(...reference.findings);
    return { profile: profile.id, results: [], findings, canPrint: !findings.some(finding => finding.severity === "BLOCKING"), unconfirmed: reference.unconfirmed };
  }
  const results: PreflightRuleResult[] = [];
  for (const item of profile.rules) {
    let candidates = colors.filter(color => matches(item.match, color));
    let status: PreflightMatch;
    if (candidates.length > 1) {
      const byCmyk = candidates.filter(color => sameCmyk(color.cmyk, item.cmyk));
      if (byCmyk.length === 1) { candidates = byCmyk; status = "NEEDS_CONFIRMATION"; } else status = "AMBIGUOUS";
    } else if (candidates.length === 0) {
      candidates = hasInk(item.cmyk) ? colors.filter(color => sameCmyk(color.cmyk, item.cmyk)) : [];
      status = candidates.length === 1 ? "NEEDS_CONFIRMATION" : candidates.length > 1 ? "AMBIGUOUS" : "NOT_PRESENT";
    } else {
      const color = candidates[0]!;
      const nameOk = !item.match.names?.length || item.match.names.some(name => name.toLowerCase() === color.name.toLowerCase());
      const idOk = !item.match.ocadIds?.length || item.match.ocadIds.includes(color.ocadId);
      status = nameOk && idOk ? "MATCHED" : "NEEDS_CONFIRMATION";
    }
    const isConfirmed = status === "NEEDS_CONFIRMATION" && confirmed.has(item.id) && candidates.length === 1;
    results.push({ rule: item.id, name: item.name, status, candidates, confirmed: isConfirmed });
    if (status === "NOT_PRESENT") findings.push({ severity: "INFO", rule: item.id, text: `${item.name} finns inte i kartan.` });
    else if (status === "NEEDS_CONFIRMATION") findings.push({ severity: isConfirmed ? "WARNING" : "BLOCKING", rule: item.id,
      text: isConfirmed ? `${item.name}: bara delvis samma namn eller id, bekräftad.` : `${item.name}: behöver bekräftas (${candidates[0]!.name}, OCAD ${candidates[0]!.ocadId}).` });
    else if (status === "AMBIGUOUS") findings.push({ severity: "BLOCKING", rule: item.id, text: `${item.name}: tvetydig, ${candidates.length} kartfärger passar.` });
    if ((status === "MATCHED" || isConfirmed) && candidates.length === 1) {
      const color = candidates[0]!;
      if (!sameCmyk(color.cmyk, item.cmyk)) findings.push({ severity: "WARNING", rule: item.id,
        text: `${item.name} ska ha CMYK ${cmykText(item.cmyk)}, kartan har ${cmykText(color.cmyk)}.` });
      if (item.overprint && !color.overprint) findings.push({ severity: "WARNING", rule: item.id, text: `${item.name} ska ha övertryck men är utslagen i kartan.` });
    }
  }
  const resolved = new Map(results.filter(result => (result.status === "MATCHED" || result.confirmed) && result.candidates.length === 1)
    .map(result => [result.rule, result.candidates[0]!]));
  for (const item of profile.rules) {
    const color = resolved.get(item.id);
    if (!color) continue;
    for (const [list, below] of [[item.below ?? [], true], [item.above ?? [], false]] as const) {
      for (const other of list) {
        const related = resolved.get(other);
        if (!related) continue;
        if (below ? color.drawOrder >= related.drawOrder : color.drawOrder <= related.drawOrder) {
          findings.push({ severity: "WARNING", rule: item.id, text: `${item.name} ska ligga ${below ? "under" : "över"} ${profile.rules.find(rule => rule.id === other)?.name ?? other}.` });
        }
      }
    }
  }
  return { profile: profile.id, results, findings, canPrint: !findings.some(finding => finding.severity === "BLOCKING") };
}
