import type { CourseSettingRequirement, RaceRole } from "@o-tid/application";

/**
 * Behörighet på en tävling (ADR-0168 beslut 4, ändrat av ADR-0172 beslut 3).
 *
 * - ADMIN: kontot har OWNER/ADMIN på eventet och får göra allt i tävlingen.
 * - FUNCTIONARY: kontot har rollen Funktionär: avläsning, direktanmälan av okänd bricka,
 *   kvar i skogen, start och speaker. En administratör har alltid också funktionärens rättigheter.
 *
 * Alla adminroutes kontrollerar rollen med `requireRaceRole` (`@o-tid/application`) och kontots session innan
 * något annat görs. Tjänsterna kontrollerar samma behörighet igen.
 */

/**
 * Det funktionären får göra, som åtgärd i `/api/admin/races/{raceId}/administrator/…` och HTTP-metod.
 * Allt som inte står här kräver administratör. Den här tabellen är den enda platsen som avgör det.
 */
export const FUNCTIONARY_ROUTES: Readonly<Record<string, readonly string[]>> = {
  /** Sessionen: läsa rollen och logga ut. */
  session: ["GET", "DELETE"],
  /** Tävlingsraden (ADR-0227 tillägg 2026-11-18): rollen, typen och datumet för avläsningens Byt funktion. */
  navigation: ["GET"],
  /** Arbetsytans ögonblicksbild: klasser och deltagare (startlista, direktanmälan, kvar i skogen). */
  "transfer-candidates": ["GET"],
  /** Avläsningen i webbläsaren: paketet och inskickade avläsningar. */
  "readout-package": ["GET"],
  readouts: ["POST"],
  /** Steg 45: avläsningar vars tider inte gick att tolka (råramarna); listan och omläsningen kräver administratör. */
  "uninterpreted-readouts": ["POST"],
  /** Okända brickor: läsa och direktanmäla (koppling till befintlig deltagare kräver administratör i tjänsten). */
  "unknown-readout-resolution": ["GET", "POST"],
  /** Direktanmälan på avläsningssidan, även köad offline (PLAN.md steg 25). */
  "readout-registrations": ["POST"],
  /** Förslag ur löpardatabasen på avläsningssidan när nätet finns (PLAN.md steg 29); uppdatera och radera kräver admin. */
  "runner-search": ["POST"],
  /** Kvar i skogen: läsa, registrera och ta tillbaka återkomst. */
  "forest-watch": ["GET"],
  "manual-return": ["POST"],
  "manual-return-withdrawal": ["POST"],
  /** Start: startläget (startat, ej start). */
  "start-correction": ["POST"],
  /** Steg 61: kartor till starten – läsa tryckantal och kartbuntslistan och skriva ut (reserven kräver administratör). */
  "map-bundles": ["GET"],
  "map-print": ["POST"],
  /** Speaker och kontrollvyn: senaste avläsningar och stafettens lag. */
  "speaker-board": ["GET"],
  relay: ["GET"],
  /** Fest (PLAN.md steg 40): läsa läget, sätta gästens namn och bardiskens in- och utcheckning. Varor och ångra kräver admin. */
  party: ["GET"],
  "party-guests": ["POST"],
  "party-desk-events": ["POST"],
  /** Mastermind med kontroller (ADR-0228): den som sköter stationen läser och skickar spelen. */
  mastermind: ["GET", "POST"]
};

/** Rollen som en åtgärd kräver. */
export function raceRoleFor(action: string, method: string): RaceRole {
  return FUNCTIONARY_ROUTES[action]?.includes(method) ? "FUNCTIONARY" : "ADMIN";
}

/** Dubbelkoll av rollkontrollens svar: rätt tävling och (för administratörens åtgärder) administratörens roll. */
export function principalAllows(principal: { raceId: string; role: RaceRole }, raceId: string, role: RaceRole): boolean {
  return principal.raceId === raceId && (role === "FUNCTIONARY" || principal.role === "ADMIN");
}

/**
 * Steg 66 (ADR-0181 beslut 5): banläggningens åtgärder prövas med banläggningens behörighet (`requireCourseSettingAccess`)
 * i stället för rollen på tävlingen: COMMENT läser och skriver notiser, SUGGEST föreslår, EDIT ändrar, ADMIN (ägare och
 * administratör) för över till tävlingen och väljer arbetssätt. Kartfilen (GET) behövs för att rita kartan och räkna
 * vägval. Den här tabellen är den enda platsen som avgör det; allt annat i tävlingen kräver rollen på eventet.
 */
export const COURSE_SETTING_ROUTES: Readonly<Record<string, Readonly<Record<string, CourseSettingRequirement>>>> = {
  "course-setting": { GET: "COMMENT", PUT: "EDIT" },
  "course-setting-import": { POST: "EDIT" },
  "course-setting-restore": { POST: "EDIT" },
  "course-setting-revisions": { GET: "COMMENT", POST: "EDIT" },
  "course-setting-revision": { GET: "COMMENT" },
  "course-setting-original": { GET: "COMMENT" },
  "course-setting-transfer": { POST: "ADMIN" },
  "course-setting-edits": { POST: "EDIT" },
  "course-setting-mode": { PUT: "ADMIN" },
  // ADR-0181 beslut 8: kartritaren (MAP) läser kartfelen (tjänsten filtrerar), svarar och markerar dem klara.
  "course-setting-notes": { GET: "MAP", POST: "COMMENT" },
  "course-setting-note-reply": { POST: "MAP" },
  "course-setting-note-status": { PUT: "MAP" },
  "course-setting-note-photo": { GET: "COMMENT" },
  // ADR-0181 beslut 8: den som skrev notisen (svaret) eller den med EDIT; det prövas i tjänsten.
  // ADR-0214 beslut 9: redigera (PATCH) gör bara den som skrev notisen eller svaret; det prövas i tjänsten.
  "course-setting-note": { DELETE: "COMMENT", PATCH: "COMMENT" },
  "course-setting-note-reply-item": { DELETE: "MAP", PATCH: "MAP" },
  // ADR-0214: länken till kartritaren skapas, visas och stängs av av den som får ändra (ägare och administratörer har EDIT).
  "course-setting-map-link": { GET: "EDIT", POST: "EDIT", DELETE: "EDIT" },
  "course-setting-suggestions": { GET: "COMMENT", POST: "SUGGEST" },
  "course-setting-suggestion-decision": { POST: "EDIT" },
  "course-setting-events": { GET: "COMMENT" },
  // Steg 67: "kollad" per kontroll (bankontrollanten får bocka).
  "course-setting-inspections": { GET: "COMMENT", PUT: "COMMENT" },
  // ADR-0175, tillägg 2026-11-21 (b): vad som berörs av nycklarna (löparnas namn), för den som får ändra.
  "course-setting-fork-letters": { GET: "EDIT" },
  // Steg 65: PDF för tryck, bara admin (ägare och administratörer); PDF:erna är aldrig publika.
  "course-setting-print-jobs": { GET: "ADMIN", POST: "ADMIN" },
  "course-setting-print-job": { DELETE: "ADMIN" },
  "course-setting-print-job-pdf": { GET: "ADMIN" },
  // ADR-0231: tryckarens länk («Skicka till tryck») skapas, visas och stängs av av ägare och administratörer.
  "course-setting-print-link": { GET: "ADMIN", POST: "ADMIN", DELETE: "ADMIN" },
  "course-setting-print-link-profile": { DELETE: "ADMIN" },
  // Ägaren 2026-11-10: sparade utskrifter; den som läser banläggningen (också med en uppgift i planen) laddar ner, den som ändrar sparar.
  "course-setting-print-files": { GET: "COMMENT", POST: "EDIT" },
  "course-setting-print-file": { GET: "COMMENT", DELETE: "EDIT" },
  // ADR-0197: papperets bilder (den som ändrar laddar upp, den som läser ser dem) och kontots mallbibliotek.
  "course-setting-paper-images": { POST: "EDIT" },
  "course-setting-paper-image": { GET: "COMMENT" },
  "course-setting-paper-library": { GET: "EDIT", POST: "EDIT" },
  "course-setting-paper-library-item": { DELETE: "EDIT" },
  "race-map-image": { GET: "MAP" },
  "race-map-source": { GET: "MAP" },
  // Ägarens plan 2026-11-13: vilket kartprojekt kartan kommer ur läser alla som läser banläggningen.
  "race-map-project": { GET: "COMMENT" }
};

/** Kravet i banläggningen för åtgärden, eller undefined (då gäller rollen på tävlingen). */
export function courseSettingRequirementFor(action: string, method: string): CourseSettingRequirement | undefined {
  return COURSE_SETTING_ROUTES[action]?.[method];
}
