import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { newKey } from "@o-tid/map-revision";
import { accountStorage } from "../../src/account-storage";
import { resetDiskBrake } from "../../src/disk-brake";
import { checkMapProjectHeavyWrite, heavyWriteProblem, HeavyWriteRefused } from "../../src/heavy-writes";
import { mapStorageUsage } from "../../src/map-content";
import { mapProjectBytes, mapProjectBytesByAccount } from "../../src/map-project-bytes";
import { createMapProjectNew } from "../../src/map-project-new";
import { createMapProjectProposal } from "../../src/map-project-proposals";
import { syncMapProject } from "../../src/map-project-sync";
import { callMcpTool } from "../../src/mcp";
import { createOrganizerEvent } from "../../src/organizer-events";
import { registerTestAccount } from "./accounts";

/**
 * ADR-0232: kartprojektens ritade objekt räknas mot ägarkontots kvot, och nödbromsen på disken. Tunga tillägg (ny karta, stora
 * förslag, MCP:s nya karta) nekas med besked; en vanlig ändring i synken går alltid igenom.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_nodbroms_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const NOW = new Date("2026-12-06T10:00:00Z");
const MB = 1024 * 1024;

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
}, 60_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_nodbroms_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});
afterEach(() => {
  delete process.env.OTID_DISK_BRAKE_PERCENT;
  resetDiskBrake();
});

const AREA = { crs: "SWEREF99TM", rings: [[[674000, 6575000], [675000, 6575000], [675000, 6576000], [674000, 6576000]]] };
const newRequest = (name: string) => ({ formatVersion: 1, requestId: randomUUID(), name, symbolSet: "ISOM2017-2", scale: 10000, declination: 6, area: AREA });

async function newProject(proof: Awaited<ReturnType<typeof registerTestAccount>>["proof"], name: string): Promise<string> {
  const created = await createMapProjectNew(db, { ...proof, request: newRequest(name) }, NOW);
  if (created.status !== "created") throw new Error(created.status);
  return created.projectId;
}

/** Ritade objekt med okomprimerbart innehåll, direkt i tabellen (som en inlagd grundkarta). */
async function drawObjects(projectId: string, accountId: string, count: number, bytesEach: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const state = { kind: "OBJECT", object: { kind: "point", symbol: "1", at: { x: index, y: 0 }, angle: 0, text: randomBytes(bytesEach).toString("base64") } };
    await db.execute(sql`insert into map_project_object (project_id, object_key, ref, state, last_edit_id, version, seq, author_account_id, edited_at, received_at)
      values (${projectId}::uuid, ${newKey(randomUUID())}, null, ${JSON.stringify(state)}::jsonb, ${randomUUID()}::uuid, 1, ${index + 1}, ${accountId}::uuid, ${NOW}, ${NOW})`);
  }
}

const stone = (x: number) => ({ editId: randomUUID(), key: newKey(randomUUID()), ref: null, base: null, kind: "ADD", at: NOW.toISOString(),
  state: { kind: "OBJECT", object: { kind: "point", symbol: "1", at: { x, y: 1 }, angle: 0 } } });

describe("ADR-0232: kartprojekten i kontots kvot", () => {
  it("räknar objekten mot ägarkontot, nekar tunga tillägg över kvoten och släpper igenom synken", async () => {
    const owner = await registerTestAccount(db, undefined, NOW);
    const accountId = owner.accountId;
    const projectId = await newProject(owner.proof, "Stora kartan");
    expect(await mapProjectBytes(db, accountId)).toBe(0);
    await drawObjects(projectId, accountId, 3, 600 * 1024);

    const drawn = await mapProjectBytes(db, accountId);
    expect(drawn).toBeGreaterThan(1.5 * MB);
    expect((await mapProjectBytesByAccount(db)).get(accountId)).toBe(drawn);
    const usage = await mapStorageUsage(db, accountId);
    expect(usage.mapProjectBytes).toBe(drawn);
    expect(usage.accountBytes).toBe(usage.accountFileBytes + drawn);

    // Lagringsvyn visar kartprojektens del och projektets ritade objekt.
    const storage = await accountStorage(db, accountId);
    expect(storage.mapProjectBytes).toBe(drawn);
    expect(storage.usedBytes).toBe(usage.accountBytes);
    expect(storage.projects.find(project => project.projectId === projectId)?.drawnBytes).toBe(drawn);

    // Kontots gräns (superadmins inställning per konto) under det använda: tunga tillägg nekas.
    await db.execute(sql`update user_account set map_quota_mb = 1 where id = ${accountId}::uuid`);
    expect(await heavyWriteProblem(db, { accountId, env: {} })).toMatchObject({ reason: "QUOTA", limitBytes: MB, mapProjectBytes: drawn });
    await expect(createMapProjectNew(db, { ...owner.proof, request: newRequest("En till") }, NOW)).rejects.toBeInstanceOf(HeavyWriteRefused);
    const big = await createMapProjectProposal(db, { ...owner.proof, projectId, request: { formatVersion: 1, requestId: randomUUID(), source: "IMPORT",
      edits: Array.from({ length: 150 }, (_, index) => stone(index)) } }, NOW).catch(error => error as unknown);
    expect(big).toBeInstanceOf(HeavyWriteRefused);
    expect((big as HeavyWriteRefused).refusal.reason).toBe("QUOTA");
    const check = await checkMapProjectHeavyWrite(db, { ...owner.proof, projectId }, NOW, {});
    expect(check).toMatchObject({ status: "ok", refusal: { reason: "QUOTA" } });
    // MCP: ett verktygsfel med beskedet.
    const tool = await callMcpTool(db, accountId, "create_map_project", { name: "AI-kartan", center_e: 674500, center_n: 6575500, width_m: 500, height_m: 500 });
    expect(tool.isError).toBe(true);
    expect(JSON.stringify(tool.content)).toContain("lagringsutrymme är fullt");

    // Handritat i synken och ett litet förslag går igenom.
    const synced = await syncMapProject(db, { ...owner.proof, projectId, request: { formatVersion: 1, clientId: "dator", since: 0, edits: [stone(5)] } }, NOW);
    expect(synced.status === "ok" && synced.response.results.map(row => (row as { status: string }).status)).toEqual(["APPLIED"]);
    const small = await createMapProjectProposal(db, { ...owner.proof, projectId, request: { formatVersion: 1, requestId: randomUUID(), edits: [stone(7)] } }, NOW);
    expect(small.status).toBe("created");

    // Superadmin höjer kontots gräns: det tunga går igen.
    await db.execute(sql`update user_account set map_quota_mb = 100 where id = ${accountId}::uuid`);
    expect(await heavyWriteProblem(db, { accountId, env: {} })).toBeNull();
    expect((await createMapProjectNew(db, { ...owner.proof, request: newRequest("Nu går det") }, NOW)).status).toBe("created");
  });

  it("räknar en medlems tillägg mot projektets ägarkonto", async () => {
    const owner = await registerTestAccount(db, undefined, NOW);
    const projectId = await newProject(owner.proof, "Ägarens karta");
    await drawObjects(projectId, owner.accountId, 2, 700 * 1024);
    await db.execute(sql`update user_account set map_quota_mb = 1 where id = ${owner.accountId}::uuid`);
    const member = await registerTestAccount(db, undefined, NOW);
    // Medlemmens eget konto är tomt, men projektets ägarkonto är fullt.
    expect(await heavyWriteProblem(db, { accountId: member.accountId, env: {} })).toBeNull();
    expect(await heavyWriteProblem(db, { accountId: member.accountId, projectId, env: {} })).toMatchObject({ reason: "QUOTA" });
  });
});

describe("ADR-0232: nödbromsen på disken", () => {
  it("nekar en ny karta och ett stort förslag men släpper igenom synken; av med 0", async () => {
    const owner = await registerTestAccount(db, undefined, NOW);
    const projectId = await newProject(owner.proof, "Före bromsen");
    // Gränsen 1 % slår till på varje disk som testet körs på.
    process.env.OTID_DISK_BRAKE_PERCENT = "1";
    resetDiskBrake();
    const refused = await createMapProjectNew(db, { ...owner.proof, request: newRequest("Under bromsen") }, NOW).catch(error => error as unknown);
    expect(refused).toBeInstanceOf(HeavyWriteRefused);
    expect((refused as HeavyWriteRefused).refusal).toMatchObject({ reason: "DISK", limitPercent: 1 });
    expect((refused as HeavyWriteRefused).message).toContain("Servern är nästan full just nu");
    await expect(createMapProjectProposal(db, { ...owner.proof, projectId, request: { formatVersion: 1, requestId: randomUUID(), source: "IMPORT",
      edits: Array.from({ length: 101 }, (_, index) => stone(index)) } }, NOW)).rejects.toBeInstanceOf(HeavyWriteRefused);
    const synced = await syncMapProject(db, { ...owner.proof, projectId, request: { formatVersion: 1, clientId: "telefon", since: 0, edits: [stone(1)] } }, NOW);
    expect(synced.status === "ok" && synced.response.results.map(row => (row as { status: string }).status)).toEqual(["APPLIED"]);

    // Ägaren 2026-12-06: en tävling inom 14 dygn (eller i går) får alltid ladda upp sin karta; en senare gör det inte.
    const race = async (raceDate: string) => {
      const created = await createOrganizerEvent(db, { ...owner.proof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
        readBody: async () => ({ formatVersion: 1, eventName: `Broms ${raceDate}`, raceName: "Natt", raceDate, timeZone: "Europe/Stockholm" }) });
      if (created.status !== "created") throw new Error(`Tävlingen kunde inte skapas: ${created.status}`);
      return created.response.raceId;
    };
    for (const date of ["2026-12-05", "2026-12-06", "2026-12-20"]) {
      expect(await heavyWriteProblem(db, { accountId: null, diskOnly: true, raceId: await race(date), now: NOW })).toBeNull();
    }
    for (const date of ["2026-12-04", "2026-12-21"]) {
      expect(await heavyWriteProblem(db, { accountId: null, diskOnly: true, raceId: await race(date), now: NOW })).toMatchObject({ reason: "DISK" });
    }

    process.env.OTID_DISK_BRAKE_PERCENT = "0";
    resetDiskBrake();
    expect((await createMapProjectNew(db, { ...owner.proof, request: newRequest("Bromsen av") }, NOW)).status).toBe("created");
  });
});
