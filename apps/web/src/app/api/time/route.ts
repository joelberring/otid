/**
 * Ägaren 2026-12-06 (enheternas klockor exakt): serverns klocka i millisekunder, för att mäta hur mycket datorns klocka går fel innan
 * enheterna ställs efter den (Kontrollera enheter). Ingen inloggning, ingen databas, inga personuppgifter. Serverns klocka hålls av
 * värdens NTP (docs/drift.md, Tävlingskväll).
 */
export function GET(): Response {
  return new Response(JSON.stringify({ formatVersion: 1, serverTimeMs: Date.now() }),
    { headers: { "cache-control": "no-store", "content-type": "application/json" } });
}
