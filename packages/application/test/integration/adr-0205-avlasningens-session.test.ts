import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate, schema } from "@o-tid/database";
import {
  authenticateUserAccountSession, renewShortSessionForReadout, loginUserAccount, READOUT_SESSION_EXTEND_BELOW_MS, SESSION_LIFETIME_MS,
  sessionIssuedAt, sessionRemembered, SHORT_SESSION_LIFETIME_MS, SHORT_SESSION_MAX_LIFETIME_MS
} from "../../src/user-account";
import { registerTestAccount, TEST_PASSWORD } from "./accounts";

/**
 * ADR-0205 tillägg 2026-12-01: avläsningsstationen förnyar en kort session (utan "Kom ihåg mig") som har mindre än sex timmar
 * kvar, så att den som loggade in på morgonen inte loggas ut mitt i nattävlingen. Långa sessioner rörs inte, en session som
 * gått ut väcks inte och en kort session lever aldrig längre än tre dygn från inloggningen.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("ADR-0205-testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_adr0205s_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
}, 120_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_adr0205s_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

const sessionIdOf = (token: string) => token.split(".")[1]!;
const HOUR = 60 * 60 * 1000;

async function login(remember: boolean) {
  const account = await registerTestAccount(db);
  const at = Date.now();
  const result = await loginUserAccount(db, { formatVersion: 1, email: account.email, password: TEST_PASSWORD, remember });
  if (result.status !== "authenticated") throw new Error("Inte inloggad");
  return { at, sessionId: sessionIdOf(result.sessionToken), sessionToken: result.sessionToken, expiresAt: Date.parse(result.response.expiresAt) };
}
const issuedAtOf = async (sessionId: string) => (await sessionIssuedAt(db, sessionId))?.getTime();

describe("ADR-0205 tillägg 2026-12-01: avläsningen förnyar en kort session", () => {
  it("förnyar först när mindre än sex timmar är kvar, till nu plus tolv timmar, med samma inloggningstid och slag", async () => {
    const short = await login(false);
    expect(await renewShortSessionForReadout(db, short.sessionId, new Date(short.at + HOUR))).toBeUndefined();
    const later = new Date(short.expiresAt - READOUT_SESSION_EXTEND_BELOW_MS + 60_000);
    const renewed = await renewShortSessionForReadout(db, short.sessionId, later);
    if (!renewed) throw new Error("Inte förnyad");
    expect(Date.parse(renewed.expiresAt)).toBe(later.getTime() + SHORT_SESSION_LIFETIME_MS);
    const newId = sessionIdOf(renewed.sessionToken);
    expect(await issuedAtOf(newId)).toBe(await issuedAtOf(short.sessionId));
    expect(await sessionRemembered(db, newId)).toBe(false);
    // Efter den gamla gränsen gäller den nya sessionen (med sin CSRF), den gamla inte.
    const afterOld = new Date(short.expiresAt + HOUR);
    expect((await authenticateUserAccountSession(db, { sessionToken: renewed.sessionToken, csrfCookie: renewed.csrfToken,
      csrfHeader: renewed.csrfToken, requireCsrf: true }, afterOld)).status).toBe("authenticated");
    expect((await authenticateUserAccountSession(db, { sessionToken: short.sessionToken }, afterOld)).status).toBe("unauthorized");
    // Den gamla sessionen gäller till sitt slut (en samtidig begäran) men förnyas inte en gång till.
    expect((await authenticateUserAccountSession(db, { sessionToken: short.sessionToken }, later)).status).toBe("authenticated");
    expect(await renewShortSessionForReadout(db, short.sessionId, new Date(later.getTime() + 60_000))).toBeUndefined();
  });

  it("rör inte en lång session (Kom ihåg mig), inte ens nära slutet", async () => {
    const long = await login(true);
    expect(await renewShortSessionForReadout(db, long.sessionId, new Date(long.at + 7 * HOUR))).toBeUndefined();
    expect(await renewShortSessionForReadout(db, long.sessionId, new Date(long.at + SESSION_LIFETIME_MS - HOUR))).toBeUndefined();
  });

  it("väcker inte en session som redan gått ut eller loggats ut", async () => {
    const short = await login(false);
    const after = new Date(short.expiresAt + 1_000);
    expect(await renewShortSessionForReadout(db, short.sessionId, after)).toBeUndefined();
    expect(await renewShortSessionForReadout(db, short.sessionId, new Date(short.expiresAt))).toBeUndefined();
    expect((await authenticateUserAccountSession(db, { sessionToken: short.sessionToken }, after)).status).toBe("unauthorized");
    const loggedOut = await login(false);
    await db.insert(schema.userAccountSessionRevocations).values({ sessionId: loggedOut.sessionId, revokedAt: new Date(), reason: "USER_LOGOUT" });
    expect(await renewShortSessionForReadout(db, loggedOut.sessionId, new Date(loggedOut.expiresAt - HOUR))).toBeUndefined();
  });

  it("förnyar aldrig längre än tre dygn från inloggningen", async () => {
    const short = await login(false);
    let current = { sessionId: short.sessionId, expiresAt: short.expiresAt };
    for (let round = 0; round < 20; round += 1) {
      const next = await renewShortSessionForReadout(db, current.sessionId, new Date(current.expiresAt - HOUR));
      if (!next) break;
      expect(Date.parse(next.expiresAt)).toBeGreaterThan(current.expiresAt);
      current = { sessionId: sessionIdOf(next.sessionToken), expiresAt: Date.parse(next.expiresAt) };
    }
    expect(current.expiresAt - short.at).toBeLessThanOrEqual(SHORT_SESSION_MAX_LIFETIME_MS + 60_000);
    expect(current.expiresAt - short.at).toBeGreaterThan(SHORT_SESSION_MAX_LIFETIME_MS - HOUR);
    expect(await renewShortSessionForReadout(db, current.sessionId, new Date(current.expiresAt - HOUR))).toBeUndefined();
    expect(await sessionRemembered(db, current.sessionId)).toBe(false);
  });
});
