import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NO_INDEX_PATH_PREFIXES } from "./no-index";
import { PUBLIC_PATHS, PUBLIC_READ_PATHS, STAFF_QUERY } from "./public-paths";

const webRoot = path.resolve(import.meta.dirname, "../..");
const appDir = path.join(webRoot, "src/app");
const caddyfile = readFileSync(path.resolve(webRoot, "../../deploy/Caddyfile"), "utf8");

/** Raderna i en namngiven matcher (`@namn { … }`) i deploy/Caddyfile. */
function caddyMatcher(name: string): string[] {
  const block = new RegExp(`^\\s*@${name}\\s*\\{([\\s\\S]*?)^\\s*\\}`, "m").exec(caddyfile)?.[1];
  if (!block) throw new Error(`Hittar inte matchern @${name} i deploy/Caddyfile`);
  return block.split("\n").map(line => line.trim()).filter(Boolean);
}

/** Sökvägarna i matchern `@namn { path … }` i deploy/Caddyfile (förval `@public`). */
function caddyPublicPaths(name = "public"): string[] {
  const lines = caddyMatcher(name).filter(line => line.startsWith("path "));
  expect(lines).toHaveLength(1);
  return lines[0]!.split(/\s+/).slice(1);
}

/** Caddys `path`-matchare: utan `*` exakt, `*` sist prefix, annars glob där `*` inte matchar `/`. */
function caddyPathMatches(pattern: string, requestPath: string): boolean {
  if (!pattern.includes("*")) return pattern === requestPath;
  if (pattern.indexOf("*") === pattern.length - 1) return requestPath.startsWith(pattern.slice(0, -1));
  const glob = pattern.split("*").map(part => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*");
  return new RegExp(`^${glob}$`).test(requestPath);
}

const isPublic = (requestPath: string) => PUBLIC_PATHS.some(pattern => caddyPathMatches(pattern, requestPath));

/** Alla sidor och route handlers under src/app som adresser (dynamiska delar blir `x`), med filens innehåll. */
function appRoutes(dir = appDir): { url: string; source: string }[] {
  const routes: { url: string; source: string }[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) routes.push(...appRoutes(full));
    else if (name === "page.tsx" || name === "route.ts") {
      const segments = path.relative(appDir, dir).split(path.sep).filter(Boolean).map(segment => segment.startsWith("[") ? "x" : segment);
      routes.push({ url: `/${segments.join("/")}`, source: readFileSync(full, "utf8") });
    }
  }
  return routes;
}

/** Översta delar under src/app som aldrig är publika: arbetsytan, admin, konto och inloggningens flöden (ADR-0177). */
/** Mastermind med kontroller är ett statiskt skal som avläsningen (`/mastermind/`), och går liksom den till `web`. Mätsidan
 * för magnetstämpling (`/magnetprov`, bara i appen) går också till `web`. */
const NOT_PUBLIC_SECTIONS = ["admin", "organizer", "superadmin", "konto", "inbjudan", "kartlank", "tryck", "recover", "verify", "oauth", "mastermind", "magnetprov"];
/** API:er som aldrig är publika; `/api/public/…` och startlistan är det. */
/** Demoläget del 2: "Prova arbetsytan" skapar ett konto och loggar in, så det går till `web` (som inloggningen). */
const NOT_PUBLIC_API = ["account", "admin", "club-import", "demo", "geo-worker", "health", "invitation", "map-link", "map-project-link", "oauth", "organizer", "print-link", "superadmin", "time"];
/** ADR-0219 (K2): MCP med åtkomstnyckel och utan kakor går till de publika instanserna (AI tar aldrig tävlingens instans). */
const PUBLIC_API = ["public", "mcp"];

describe("publika sökvägar (ADR-0177): en lista i koden och i deploy/Caddyfile", () => {
  it("matchern @public i Caddyfile har exakt sökvägarna i PUBLIC_PATHS i samma ordning", () => {
    const fromCaddy = caddyPublicPaths();
    expect(new Set(fromCaddy).size).toBe(fromCaddy.length);
    expect(fromCaddy).toEqual([...PUBLIC_PATHS]);
  });

  it("matchern gäller bara den som saknar sessionskaka", () => {
    expect(caddyfile).toMatch(/@public\s*\{[^}]*not header_regexp Cookie[^}]*__Host-otid-organizer-session/);
  });

  it("ADR-0177 tillägg 2026-12-01: @publicread har PUBLIC_READ_PATHS och gäller också inloggade", () => {
    const fromCaddy = caddyPublicPaths("publicread");
    expect(fromCaddy).toEqual([...PUBLIC_READ_PATHS]);
    expect(caddyMatcher("publicread").filter(line => !line.startsWith("path "))).toEqual([]);
    // Varje läsväg är också publik, så att instansen och grinden redan klarar den utan inloggning.
    for (const pattern of PUBLIC_READ_PATHS) expect(isPublic(pattern.replaceAll("*", "x")), pattern).toBe(true);
    const isRead = (requestPath: string) => PUBLIC_READ_PATHS.some(pattern => caddyPathMatches(pattern, requestPath));
    for (const sample of ["/results/x", "/results/x/splits", "/starts/x", "/t/abc123", "/t/abc123/live", "/api/public/races/x/results",
      "/api/public/races/x/result-events", "/api/public/races/x/results/y/gps-route", "/api/races/x/start-list", "/_next/static/chunks/a.js", "/icons/a.png"]) expect(isRead(sample), sample).toBe(true);
    // Mitt O-Tid, gruppernas och festens sidor, kartritarens länk, AI-kopplingen och allt som inte är publikt stannar som förut.
    for (const sample of ["/", "/g/x", "/fest/x", "/kartfel/x", "/kod", "/api/public/map-link/x", "/api/public/pictures/event/x", "/api/mcp",
      "/organizer", "/admin/x/speaker", "/api/admin/races/x/administrator/speaker-board", "/api/map-link/x/reply", "/readout/"]) {
      expect(isRead(sample), sample).toBe(false);
    }
  });

  it("speakerns anrop med sessionskaka går till web (@staffread före @publicread före @public)", () => {
    const staff = caddyMatcher("staffread");
    expect(staff).toContain("path /api/public/races/*");
    expect(staff).toContain(`query ${STAFF_QUERY}`);
    expect(staff.some(line => /^header_regexp Cookie .*__Host-otid-organizer-session\|otid_organizer_session/.test(line))).toBe(true);
    expect(caddyfile).toMatch(/handle @staffread \{\s*reverse_proxy \{\$OTID_UPSTREAM:web:3000\}/);
    expect(caddyfile).toMatch(/handle @publicread \{\s*reverse_proxy \{\$OTID_PUBLIC_UPSTREAM:web-public:3000\}/);
    const order = ["handle @staffread", "handle @publicread", "handle @public {", "handle {"].map(text => caddyfile.indexOf(text));
    expect(order.every(index => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const speaker = readFileSync(path.join(webRoot, "src/components/speaker-page.tsx"), "utf8");
    expect(speaker.match(/STAFF_QUERY/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("varje sida eller route som läser med publikens pool (publicDb) är publik", () => {
    const users = appRoutes().filter(route => /\bpublicDb\b/.test(route.source));
    expect(users.length).toBeGreaterThan(0);
    for (const route of users) expect(isPublic(route.url), route.url).toBe(true);
  });

  it("sidor som inte indexeras (no-index.ts) är publika", () => {
    for (const prefix of NO_INDEX_PATH_PREFIXES.filter(prefix => prefix !== "/api/")) expect(PUBLIC_PATHS, prefix).toContain(`${prefix}*`);
  });

  it("varje avsnitt under src/app är antingen publikt eller uttryckligen inte; inget av admin, konto eller arbetsytan är publikt", () => {
    for (const { url } of appRoutes()) {
      const [section = "", sub = ""] = url.split("/").slice(1);
      if (section === "api") {
        if (PUBLIC_API.includes(sub)) expect(isPublic(url), url).toBe(true);
        else if (/^\/api\/races\/x\/start-list(\/|$)/.test(url)) expect(isPublic(url), url).toBe(true);
        else {
          expect(isPublic(url), url).toBe(false);
          if (sub !== "races") expect(NOT_PUBLIC_API, url).toContain(sub);
        }
      } else if (NOT_PUBLIC_SECTIONS.includes(section)) expect(isPublic(url), url).toBe(false);
      else expect(isPublic(url), url).toBe(true);
    }
    for (const sample of ["/organizer", "/organizer/x", "/admin/x", "/superadmin", "/konto", "/readout/", "/mastermind/", "/course-setting-sw.js", "/map-project-sw.js",
      "/api/races/x/imports", "/api/admin/races/x/administrator/map/source", "/api/map-link/x/reply"]) {
      expect(isPublic(sample), sample).toBe(false);
    }
  });

  it("webbläsarens filer för de publika sidorna (ikoner och manifest) är publika", () => {
    for (const name of readdirSync(appDir)) {
      const file = { "favicon.ico": "/favicon.ico", "icon.svg": "/icon.svg", "apple-icon.png": "/apple-icon.png",
        "manifest.ts": "/manifest.webmanifest", "robots.ts": "/robots.txt" }[name];
      if (file) expect(isPublic(file), file).toBe(true);
    }
    for (const name of readdirSync(path.join(webRoot, "public/icons"))) expect(isPublic(`/icons/${name}`), name).toBe(true);
    for (const dir of ["startsida", "startsida/en", "malningar", "spel"]) {
      for (const name of readdirSync(path.join(webRoot, "public", dir))) expect(isPublic(`/${dir}/${name}`), `${dir}/${name}`).toBe(true);
    }
    expect(isPublic("/_next/static/chunks/a.js")).toBe(true);
  });

  it("matcharen följer Caddys regler för *", () => {
    expect(caddyPathMatches("/api/races/*/start-list", "/api/races/abc/start-list")).toBe(true);
    expect(caddyPathMatches("/api/races/*/start-list", "/api/races/a/b/start-list")).toBe(false);
    expect(caddyPathMatches("/results/*", "/results/abc/splits")).toBe(true);
    expect(caddyPathMatches("/results", "/results/abc")).toBe(false);
  });
});
