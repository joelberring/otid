/**
 * Steg 54 (ADR-0177): sökvägarna som Caddy skickar till publikens instanser (`web-public`/`web-public2`) när besökaren inte
 * har någon sessionskaka. Samma lista, i samma ordning och med Caddys syntax, står i matchern `@public` i `deploy/Caddyfile`;
 * `public-paths.test.ts` kräver att de stämmer. Ändra båda samtidigt (och kör `dc restart caddy` på servern, docs/drift.md).
 *
 * Caddys `path`: utan `*` hela sökvägen, `*` sist = prefix, `*` mitt i = tecken utom `/`.
 * Allt annat (arbetsytan, admin, konto, inloggning, svaren på kartritarens länk) går till `web`.
 */
export const PUBLIC_PATHS = [
  "/", "/om", "/integritet", "/sprak", "/kod", "/kartbank", "/nytt",
  "/results", "/results/*", "/starts", "/starts/*", "/t/*", "/fest/*", "/g/*", "/kartfel/*",
  "/api/public/*", "/api/races/*/start-list", "/api/races/*/start-list/*", "/api/mcp", "/.well-known/*",
  "/_next/static/*", "/startsida/*", "/malningar/*", "/spel/*", "/fonts/*",
  "/favicon.ico", "/icon.svg", "/apple-icon.png", "/manifest.webmanifest", "/icons/*", "/robots.txt"
] as const;

/**
 * ADR-0177 tillägg 2026-12-01 (inför nattävlingen 9 december): de publika läsvägarna går till publikens instanser OCKSÅ för
 * den som är inloggad – en klubbmedlem som tittar på Live eller resultaten ska inte hamna i `web`, processen och poolen som
 * avläsningen använder. Matchern `@publicread` i `deploy/Caddyfile` har samma lista (testet kräver det). Varje sökväg här
 * matchas också av `PUBLIC_PATHS`. Grinden (`publicRaceGate`, `isRaceStaff`) prövar sessionen i databasen, så förhandsvisning,
 * medlemssidor och hemliga banor för funktionärer fungerar i alla instanser.
 *
 * Inte här (går som förut till `web` för den som är inloggad): `/` (Mitt O-Tid), `/kartfel/*` och kartlänkens läsning, `/g/*`,
 * `/fest/*`, `/kod`, bilderna under `/api/public/pictures` och `/api/public/news` och allt som inte är publikt.
 */
export const PUBLIC_READ_PATHS = [
  "/results", "/results/*", "/starts", "/starts/*", "/t/*",
  "/api/public/races/*", "/api/races/*/start-list", "/api/races/*/start-list/*",
  "/_next/static/*", "/startsida/*", "/malningar/*", "/spel/*", "/fonts/*",
  "/favicon.ico", "/icon.svg", "/apple-icon.png", "/manifest.webmanifest", "/icons/*", "/robots.txt"
] as const;

/**
 * Speakerns publika anrop (resultaten, radion och resultatströmmen) bär den här frågan. Med en sessionskaka skickar Caddy dem
 * till `web` (matchern `@staffread`), så att speakern under en tävling aldrig står i publikens kö eller får äldre listor.
 * Frågan ger ingen behörighet: tjänsterna prövar sessionen som vanligt.
 */
export const STAFF_QUERY = "staff=1";
