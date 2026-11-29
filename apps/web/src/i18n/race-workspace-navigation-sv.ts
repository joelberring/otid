import { plural } from "./plural";

export const raceWorkspaceNavigationSv = {
  backToEvents: "Mitt O-Tid",
  /** Steg F7: över stegets rubrik och knappen till nästa steg längst ned. */
  stepOf: (step: number, steps: number) => `Steg ${step} av ${steps}`,
  nextStep: (name: string) => `Vidare till ${name}`,
  /** Ägaren 2026-11-03: banläggningen som eget mål i arbetsytan (sidopanelen och Meny). */
  courseSetting: "Banläggning",
  mapErrors: "Kartfel",
  courseSettingStatus: { EDIT: "Kartan, banor och utskrift", SUGGEST: "Du föreslår ändringar", COMMENT: "Läsa och kommentera", MAP: "Kartfelen" } as const,
  /** Översynen 2026-11-17: övningarna i mobilen ställs in i banläggningen och följs på ledarens sida. */
  mobileExercise: "Övning i mobilen",
  mobileExerciseSetup: "Bingo, Sänka skepp och virtuella kontroller",
  mobileExerciseOn: (mode: "BINGO" | "SHIPS" | "CONTROLS") =>
    `${mode === "SHIPS" ? "Sänka skepp" : mode === "CONTROLS" ? "Virtuella kontroller" : "Bingo"} är på · ledarens sida`,
  /** PR #2: Mastermind med kontroller i en träning (stationens eget skal; resultaten stannar i webbläsaren). */
  mastermind: "Mastermind med kontroller",
  mastermindStatus: "Lek med SI-enheter och avläsningsstationen",
  checklist: "Checklista",
  steps: { COURSES: "Banor", CLASSES: "Klasser", ENTRIES: "Anmälda", START: "Start", READOUT: "Avläsning", RESULTS: "Resultat" },
  staff: "Funktionärer",
  speaker: "Speaker",
  search: "Sök namn, klubb, klass eller bricka",
  classFilter: "Klass",
  rosterOrder: "Ordning",
  rosterNameOrder: "Efternamn",
  rosterFixedStartOrder: "Starttid",
  rosterFixedStartOrderHelp: "Fri start och saknad starttid sist",
  rows: "Rader per sida",
  entriesEmpty: "Inga anmälda ännu.",
  entriesEmptyHelp: "Lägg till deltagarna en i taget. Formuläret står kvar mellan deltagarna.",
  entriesImport: "eller importera anmälningar",
  /** ADR-0191 beslut 3: importen av anmälda har sin plats här. */
  entriesImportLink: "Importera anmälda (IOF XML)",
  entriesImportHelp: "Från Eventor: Inställningar → Eventor.",
  selectedHelp: "Välj en deltagare i tabellen för uppgifter, kontrolltider och ändringar.",
  selectedContext: "Vald deltagare utanför synlig tabellsida",
  selected: "Vald",
  selectedOutsideFilters: "utanför aktuellt urval",
  selectedOnPage: (page: number) => `på sida ${page}`,
  revealFilteredSelected: "Rensa filter och visa vald",
  revealSelectedOnPage: (page: number) => `Visa vald på sida ${page}`,
  participantSequence: "Deltagare i aktuellt urval",
  previousParticipant: "Föregående",
  nextParticipant: "Nästa",
  participantPosition: (position: number, total: number) => `${position} av ${total} i aktuellt urval`,
  participantOutsideSequence: "Vald deltagare är utanför aktuellt urval",
} as const;

/** Delarnas läge i sidopanelen (`sectionStatus`); namnet på delen avgör hur antalet skrivs. */
export const sectionStatusSv = {
  noCourses: "Ingen bana ännu",
  noControls: "Inga kontroller ännu",
  courses: (count: number) => plural(count, "bana", "banor"),
  noClasses: "Ingen klass ännu",
  noClassesPlural: "Inga klasser ännu",
  classes: (count: number) => plural(count, "klass", "klasser"),
  noTeams: "Inga lag ännu",
  teams: (teams: number, runners: number) => `${plural(teams, "lag", "lag")} · ${plural(runners, "löpare", "löpare")}`,
  noParticipants: "Inga deltagare ännu",
  participants: (count: number) => plural(count, "deltagare", "deltagare"),
  noEntries: "Inga anmälda ännu",
  entries: (count: number) => plural(count, "anmäld", "anmälda"),
  missingStartTimes: (count: number) => `${count} saknar starttid`,
  freeStart: "Fri start",
  startTimesReady: "Starttider klara",
  published: "Publicerad",
  unpublished: "Inte publicerad",
  hidden: "Dold",
  readOut: (count: number) => `${count} avlästa`,
  inForest: (count: number) => `${count} kvar`,
  unknownCards: (count: number) => plural(count, "okänd bricka", "okända brickor"),
  mispunched: (count: number) => `${plural(count, "felstämplad", "felstämplade")} att titta på`,
  noResults: "Inga resultat ännu",
  results: (count: number) => plural(count, "resultat", "resultat"),
  party: "Varor, köp och export",
  /** Översynen 2026-11-17: Personer som egen del. */
  people: "Funktionärer och behörigheter"
} as const;
