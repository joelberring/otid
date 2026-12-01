import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Steg 54 och tävlingskvällen (2026-12-01): tävlingens pool väntar högst 5 s på en ledig anslutning (inget hängande anrop;
 * avläsningen svarar 503 och skickar om) men har ingen frågetidsgräns; publikens pool har sina tidsgränser.
 */
const created = vi.hoisted(() => [] as { url: string; options: Record<string, unknown> }[]);
vi.mock("@o-tid/database", () => ({
  createDatabase: (url: string, options: Record<string, unknown> = {}) => { created.push({ url, options }); return { db: {}, pool: {} }; }
}));

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); created.length = 0; delete (globalThis as { oTidDatabase?: unknown }).oTidDatabase;
  delete (globalThis as { oTidPublicDatabase?: unknown }).oTidPublicDatabase; });

async function pools(environment: Record<string, string>) {
  vi.stubEnv("DATABASE_URL", "postgresql://otid:x@localhost:5432/otid");
  for (const [name, value] of Object.entries(environment)) vi.stubEnv(name, value);
  await import("./db");
  return Object.fromEntries(created.map(pool => [String(pool.options.applicationName), pool.options]));
}

describe("databaspoolerna", () => {
  it("tävlingens pool i web: 10 anslutningar, 5 s väntan på en anslutning, ingen statement_timeout", async () => {
    const byName = await pools({ OTID_INSTANCE_ROLE: "competition" });
    expect(byName["otid-web"]).toMatchObject({ max: 10, connectionTimeoutMillis: 5_000, idleInTransactionTimeoutMs: 60_000 });
    expect(byName["otid-web"]).not.toHaveProperty("statementTimeoutMs");
    expect(byName["otid-public"]).toMatchObject({ max: 3, statementTimeoutMs: 5_000, connectionTimeoutMillis: 8_000 });
  });

  it("väntan går att ändra i miljön", async () => {
    const byName = await pools({ OTID_INSTANCE_ROLE: "competition", OTID_DB_CONNECTION_TIMEOUT_MS: "3000" });
    expect(byName["otid-web"]).toMatchObject({ connectionTimeoutMillis: 3_000 });
  });

  it("publikens instans har bara publikens pool", async () => {
    const byName = await pools({ OTID_INSTANCE_ROLE: "public" });
    expect(Object.keys(byName)).toEqual(["otid-public"]);
    expect(byName["otid-public"]).toMatchObject({ max: 8 });
  });
});
