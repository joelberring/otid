/**
 * Förslag B (ägaren 2026-11-18, ADR-0227 tillägg): flikraden nertill för inloggade i telefonbredd. Ren TypeScript: vilken flik som är
 * aktiv för en sökväg och var raden inte visas. Raden ritas bara av de inloggade delarnas layouter (`/organizer`, `/admin`,
 * `/konto`, `/superadmin`); publika sidor har den aldrig.
 */
export type AppTab = "home" | "maps" | "courses" | "events" | "club";

export interface AppTabLink { tab: AppTab; href: string }

/** Flikarnas mål. Steg F4: egna sidor för Banor, Träningar och Klubb (förut ankare i Mitt O-Tid). */
export const APP_TAB_LINKS: readonly AppTabLink[] = [
  { tab: "home", href: "/organizer" },
  { tab: "maps", href: "/organizer/map-projects" },
  { tab: "courses", href: "/organizer/banor" },
  { tab: "events", href: "/organizer/arrangemang" },
  { tab: "club", href: "/organizer/clubs" }
];

/** Ankaret på Banor som öppnar panelen Lägg banor (Mitt O-Tids knapp och «+» leder dit). */
export const COURSE_TAB_HASH = "#lagg-banor";

const ADMIN = /^\/admin\/[^/]+(\/.*)?$/;

/**
 * Sidor i de inloggade delarna där raden inte visas: helskärmslägen och kioskvyer. Kartredigeraren, banläggningen med sina
 * undersidor (rityta, layout, utskrift, kontrollbeskrivningar, kartfel), speakern, stationerna, avläsningen och klubbens
 * utskrift av terminsplaneringen och klubbens Kontrollera enheter.
 */
export function appTabsHidden(pathname: string): boolean {
  const path = trim(pathname);
  if (/^\/organizer\/map-projects\/[^/]+\/map$/.test(path)) return true;
  if (/^\/organizer\/clubs\/[^/]+\/planering\/utskrift$/.test(path)) return true;
  // Ägaren 2026-12-05: klubbens Kontrollera enheter är ett arbetsläge som Läs ut enheter.
  if (/^\/organizer\/clubs\/[^/]+\/enheter$/.test(path)) return true;
  const admin = ADMIN.exec(path);
  if (admin) {
    const rest = admin[1] ?? "";
    return /^\/(course-setting|speaker|stations|readout)(\/|$)/.test(rest);
  }
  return false;
}

/** Fliken som hör till sidan, eller null (Mitt konto, superadmin). */
export function activeAppTab(pathname: string): AppTab | null {
  const path = trim(pathname);
  if (path === "/organizer" || path === "/organizer/nytt") return "home";
  if (path === "/organizer/map-projects" || path.startsWith("/organizer/map-projects/")) return "maps";
  if (path === "/organizer/banor") return "courses";
  if (path === "/organizer/arrangemang" || path.startsWith("/organizer/arrangemang/")) return "events";
  if (/^\/organizer\/(clubs|groups)(\/|$)/.test(path)) return "club";
  const admin = ADMIN.exec(path);
  if (admin) return /^\/course-setting(\/|$)/.test(admin[1] ?? "") ? "courses" : "events";
  return null;
}

/** Huvudsidorna (en per flik): telefonens sidhuvud har loggan i stället för «‹». */
const MAIN_PAGES = new Set(APP_TAB_LINKS.map(link => link.href));

/**
 * Steg F1 (ADR-0170 tillägg 2026-11-28): telefonens sidhuvud i det inloggade skalet. Huvudsidorna har loggan till vänster och ger
 * null; alla andra sidor får en bakåtlänk till sin förälder. Steg F4: en sida med ett valt avsnitt (`?avsnitt=…`, kontot och
 * kartprojektet) går tillbaka till sin lista med avsnitten.
 */
export function appTabParent(pathname: string, search = ""): string | null {
  const path = trim(pathname);
  if (new URLSearchParams(search).has("avsnitt")) return path;
  if (MAIN_PAGES.has(path)) return null;
  if (path.startsWith("/organizer/map-projects/")) return "/organizer/map-projects";
  if (path.startsWith("/organizer/arrangemang/")) return "/organizer/arrangemang";
  const club = /^\/organizer\/clubs\/([^/]+)\/.+$/.exec(path);
  if (club) return `/organizer/clubs/${club[1]}`;
  if (/^\/organizer\/(clubs|groups)\/[^/]+$/.test(path)) return "/organizer/clubs";
  if (/^\/konto\/.+$/.test(path)) return "/konto";
  return "/organizer";
}

/** Steg F4: «+» i telefonens sidhuvud på Hem och Träningar, till sidan med det man kan skapa. */
export function appTopNew(pathname: string): string | null {
  const path = trim(pathname);
  if (path === "/organizer") return "/organizer/nytt";
  if (path === "/organizer/arrangemang") return "/organizer/arrangemang/nytt";
  return null;
}

/** Rubriken mitt i telefonens sidhuvud: «Mitt O-Tid» i navet, annars flikens namn, Mitt konto eller Superadmin. */
export type AppTopTitle = AppTab | "hub" | "account" | "superadmin";

export function appTopTitle(pathname: string): AppTopTitle {
  const path = trim(pathname);
  if (path === "/organizer") return "hub";
  if (path === "/konto" || path.startsWith("/konto/")) return "account";
  if (path === "/superadmin" || path.startsWith("/superadmin/")) return "superadmin";
  return activeAppTab(path) ?? "hub";
}

/** Utan avslutande snedstreck (utom för roten) och utan fråga eller ankare. */
function trim(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] ?? "";
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}
