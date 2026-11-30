import { normalizeRaceType, type RaceType } from "@o-tid/contracts";

/**
 * ADR-0170 beslut 1: tävlingstypen styr vilka delar av arbetsytan som syns och vilka förval som gäller.
 * Det här är den enda platsen som avgör det. Typen är en vy: funktionerna och data finns kvar i den
 * gemensamma kärnan, bara synligheten skiljer.
 */

/**
 * Delarna i sidopanelen, i banans ordning. Personer och Inställningar ligger alltid sist, utanför banan (översynen 2026-11-17:
 * Personer med behörighet är en egen del i stället för ett avsnitt mitt i Inställningar).
 */
export type SectionId = "COURSES" | "CLASSES" | "ENTRIES" | "START" | "PUBLISH" | "READOUT" | "RESULTS" | "PARTY" | "PEOPLE" | "SETTINGS";

/** Det innehåll som en del visar. En del kan visa flera (Träning: banor och klasser på samma ställe). */
export type Panel = "COURSES" | "CLASSES" | "ROGAINING" | "ENTRIES" | "START" | "PUBLISH" | "READOUT" | "RESULTS" | "PARTY" | "PEOPLE" | "SETTINGS";

/** Delens namn; texterna finns i i18n (`raceTypeSv.sections`). */
export type SectionLabel = "COURSES" | "COURSES_CLASSES" | "CONTROLS_POINTS" | "CLASSES" | "CLASSES_LEGS" | "ENTRIES" |
  "PARTICIPANTS" | "TEAMS" | "START" | "PUBLISH" | "READOUT" | "RESULTS" | "PARTY" | "PEOPLE" | "SETTINGS";

export type Section = { id: SectionId; label: SectionLabel; panels: readonly Panel[] };

export type RaceTypeFeatures = {
  /** Lottning i Start. */ draw: boolean;
  /** Egen speakersida. */ speaker: boolean;
  /** Import av anmälda och startlistor (IOF XML) under Inställningar. */ import: boolean;
  /** Eventor under Inställningar (ADR-0170 beslut 4): Tävling, gafflade banor och Stafett. Banfil kan alla typer läsa under Banor. */
  eventor: boolean;
  /** Bara nyckeln och löpardatabasen från Eventor (fest, steg 42): namnförslag för okända brickor, ingen tävlingsimport. */
  eventorRunners: boolean;
  /** Fastställande i Resultat. */ finalization: boolean;
  /** Stafettklasser, lag och sträckor. */ relay: boolean;
  /** Banvarianter (gafflingar). ADR-0188 beslut 5: Tävling har dem; de syns när en bana är gafflad. */ variants: boolean;
  /** Banor visar varianterna och gafflingskontrollen utfällda. */ variantsProminent: boolean;
  /** Arrangören väljer startsätt per klass. Annars alltid fri start; nya klasser får fri start och lottningen sätter minutstart. */
  startRuleChoice: boolean;
  /** Rogaining (ADR-0170 beslut 5): nya klasser får tidsgräns och straff; kontrollerna har poäng. */
  rogaining: boolean;
  /** Radiokontroller via ROC/OResults under Inställningar (ADR-0172 beslut 5): alla typer utom Träning och Rogaining. */
  radio: boolean;
};

export type RaceTypeProfile = {
  type: RaceType;
  /** Delarna längs banan, från start till mål (Resultat). */
  course: readonly Section[];
  /** Personer med behörighet. Saknas för funktionären (ADR-0172 beslut 3). */
  people?: Section | undefined;
  /** Saknas för funktionären (ADR-0172 beslut 3). */
  settings?: Section | undefined;
  features: RaceTypeFeatures;
};

/** Vem som arbetar i arbetsytan (ADR-0172 beslut 3). */
export type WorkspaceRole = "ADMIN" | "FUNCTIONARY";

const section = (id: SectionId, label: SectionLabel, panels: readonly Panel[] = [id as Panel]): Section => ({ id, label, panels });
const courses = section("COURSES", "COURSES");
const classes = section("CLASSES", "CLASSES");
const entries = section("ENTRIES", "ENTRIES");
const start = section("START", "START");
/** ADR-0172 beslut 4: tävlingen syns publikt först när den är publicerad. Före avläsningen, så att resultaten kan följas. */
const publish = section("PUBLISH", "PUBLISH");
const readout = section("READOUT", "READOUT");
const results = section("RESULTS", "RESULTS");
const people = section("PEOPLE", "PEOPLE");
const settings = section("SETTINGS", "SETTINGS");

const none: RaceTypeFeatures = { draw: false, speaker: false, import: false, eventor: false, eventorRunners: false, finalization: false, relay: false, variants: false,
  variantsProminent: false, startRuleChoice: false, rogaining: false, radio: false };
const competition: RaceTypeFeatures = { ...none, draw: true, speaker: true, import: true, eventor: true, finalization: true, startRuleChoice: true,
  radio: true, variants: true, variantsProminent: true };

const profiles: Record<Exclude<RaceType, "FORKED">, Omit<RaceTypeProfile, "type" | "people" | "settings">> = {
  TRAINING: {
    course: [section("COURSES", "COURSES_CLASSES", ["COURSES", "CLASSES"]), section("ENTRIES", "PARTICIPANTS"), publish, readout, results],
    features: none
  },
  SMALL: {
    course: [courses, classes, entries, start, publish, readout, results],
    features: { ...none, startRuleChoice: true, radio: true }
  },
  STANDARD: {
    course: [courses, classes, entries, start, publish, readout, results],
    features: competition
  },
  RELAY: {
    course: [courses, section("CLASSES", "CLASSES_LEGS"), section("ENTRIES", "TEAMS"), start, publish, readout, results],
    features: { ...none, speaker: true, eventor: true, finalization: true, relay: true, variants: true, startRuleChoice: true, radio: true }
  },
  ROGAINING: {
    course: [section("COURSES", "CONTROLS_POINTS", ["ROGAINING", "COURSES", "CLASSES"]), section("ENTRIES", "PARTICIPANTS"),
      publish, readout, results],
    features: { ...none, rogaining: true }
  },
  /** Fest med bardisk (PLAN.md steg 40): varor, gäster, köp, utcheckning och export på ett ställe, sedan Publicera. */
  PARTY: {
    course: [section("PARTY", "PARTY"), publish],
    features: { ...none, eventorRunners: true }
  }
};

/** ADR-0188 beslut 5: FORKED (äldre tävlingar) visas som Tävling. */
export function raceTypeProfile(type: RaceType): RaceTypeProfile {
  const normalized = normalizeRaceType(type);
  return { type: normalized, people, settings, ...profiles[normalized] };
}

/**
 * Funktionärens del av arbetsytan (ADR-0172 beslut 3): Start (startlistorna, om typen har Start) och Avläsning
 * (kontrollvyn, okända brickor med direktanmälan och kvar i skogen). Inga Inställningar. Samma delar som
 * administratören ser, bara färre; servern nekar allt annat oavsett vad vyn visar.
 */
const FUNCTIONARY_SECTIONS: readonly SectionId[] = ["START", "READOUT", "PARTY"];

export function profileForRole(profile: RaceTypeProfile, role: WorkspaceRole): RaceTypeProfile {
  if (role === "ADMIN") return profile;
  return { ...profile, people: undefined, settings: undefined,
    course: profile.course.filter(row => FUNCTIONARY_SECTIONS.includes(row.id)).map(row => ({ ...row, panels: [row.id as Panel] })) };
}

/** Alla delar som typen visar: banans delar, Personer och Inställningar. */
export function visibleSections(profile: RaceTypeProfile): readonly Section[] {
  return [...profile.course, ...(profile.people ? [profile.people] : []), ...(profile.settings ? [profile.settings] : [])];
}

/** Delen med ett visst id, eller undefined om typen inte visar den. */
export function sectionById(profile: RaceTypeProfile, id: SectionId): Section | undefined {
  return visibleSections(profile).find(row => row.id === id);
}

/** Den del som visar ett visst innehåll (t.ex. klasserna ligger i "Banor & klasser" för Träning). */
export function sectionForPanel(profile: RaceTypeProfile, panel: Panel): Section | undefined {
  return visibleSections(profile).find(row => row.panels.includes(panel));
}

/** Delen som ska visas: den valda om typen har den, annars `fallback` eller banans första del. */
export function activeSection(profile: RaceTypeProfile, id: SectionId, fallback?: SectionId): Section {
  return sectionById(profile, id) ?? (fallback ? sectionById(profile, fallback) : undefined) ?? profile.course[0]!;
}

/**
 * Användartest 2026-11-12: varje del har ett värde för djuplänken `/admin/{id}/manage?del=…`, och undersidornas
 * "Tillbaka"-länkar använder dem. En del som typen inte har (Klasser i Träning) visar delen där innehållet ligger.
 */
export const SECTION_SLUGS: Record<SectionId, string> = { COURSES: "banor", CLASSES: "klasser", ENTRIES: "anmalda", START: "start",
  PUBLISH: "publicera", READOUT: "avlasning", RESULTS: "resultat", PARTY: "fest", PEOPLE: "personer",
  SETTINGS: "installningar" };

/** Delen för ett `del`-värde (också med å, ä, ö och versaler), eller undefined. */
export function sectionFromSlug(value: string | null | undefined): SectionId | undefined {
  const slug = (value ?? "").trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  return (Object.keys(SECTION_SLUGS) as SectionId[]).find(id => SECTION_SLUGS[id] === slug);
}

/**
 * Felsökningen 2026-11-30: står delen i adressen (`?del=…`) och arbetsytan byter till en annan del, ska adressen följa med, annars
 * öppnar en omladdning den gamla delen (och läget som följer sidan byter tillbaka till den delens läge). Ger den nya sökdelen, eller
 * undefined när adressen saknar `del` (då öppnar omladdningen arbetsytans förval som förut) eller redan visar delen. Avsnittet
 * (`avsnitt`) hör till Inställningar och försvinner när man lämnar dem.
 */
export function searchForSection(search: string, section: SectionId): string | undefined {
  const params = new URLSearchParams(search);
  const linked = params.get("del");
  if (linked === null || sectionFromSlug(linked) === section) return undefined;
  params.set("del", SECTION_SLUGS[section]);
  params.delete("avsnitt");
  return `?${params.toString()}`;
}

/** Arbetsytans adress, med delen som ska öppnas. */
export function workspacePath(raceId: string, section?: SectionId): string {
  return `/admin/${raceId}/manage${section ? `?del=${SECTION_SLUGS[section]}` : ""}`;
}
