import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Granskningen 3.3: lastskyddet för publiken kringgås inte med en påhittad sessionskaka. ADR-0177 tillägg 2026-12-01: bara
 * tävlingens arrangörer och funktionärer (som databasen känner igen) går förbi kön; en vanlig inloggad åskådare köar som
 * alla andra. Svaret minns en kort stund per tävling.
 */
const state = vi.hoisted(() => ({ cookie: "", valid: false, authCalls: 0, admits: 0, hold: false, release: undefined as (() => void) | undefined, gate: undefined as Promise<void> | undefined }));
vi.mock("server-only", () => ({}));
vi.mock("./db", () => ({ db: {}, pool: {}, database: {}, publicDb: {}, publicDatabase: {} }));
vi.mock("./public-load", () => ({
  publicBusyResponse: () => new Response(null, { status: 503 }),
  publicLoad: () => ({ admit: async () => { state.admits += 1; return { kind: "admitted", release: () => undefined }; } })
}));
vi.mock("@o-tid/application", () => ({
  isRaceStaff: async (_db: unknown, race: string) => { state.authCalls += 1; if (state.hold) await (state.gate ??= new Promise<void>(resolve => { state.release = resolve; })); return state.valid && race === raceId; },
  publicRaceGate: async () => ({ access: "PUBLIC", privateCache: false })
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) =>
  state.cookie && name === "otid_organizer_session" ? { name, value: state.cookie } : undefined }) }));

const raceId = "10000000-0000-4000-8000-000000000001";
const otherRaceId = "10000000-0000-4000-8000-000000000002";

describe("publikt lastskydd och sessionskakan", () => {
  beforeEach(() => { state.cookie = ""; state.valid = false; state.authCalls = 0; state.admits = 0; });

  it("en påhittad kaka får en plats i kön som alla andra", async () => {
    const { publicRaceResponse } = await import("./public-race-gate");
    state.cookie = "påhittad-kaka-x".replaceAll("å", "a").replaceAll("ä", "a");
    await publicRaceResponse(raceId, () => Response.json({}));
    expect(state.admits).toBe(1);
  });

  it("tävlingens funktionär går förbi kön och minns i 30 sekunder", async () => {
    const { publicRaceResponse } = await import("./public-race-gate");
    state.cookie = "giltig-session-1"; state.valid = true;
    await publicRaceResponse(raceId, () => Response.json({}));
    await publicRaceResponse(raceId, () => Response.json({}));
    expect(state.admits).toBe(0);
    expect(state.authCalls).toBe(1);
  });

  it("en inloggad som inte är funktionär på just den tävlingen köar som publiken", async () => {
    const { publicRaceResponse } = await import("./public-race-gate");
    state.cookie = "giltig-session-annan-tavling"; state.valid = true;
    await publicRaceResponse(otherRaceId, () => Response.json({}));
    await publicRaceResponse(otherRaceId, () => Response.json({}));
    expect(state.admits).toBe(2);
    expect(state.authCalls).toBe(1);
  });

  it("en ogiltig kaka kontrolleras en gång och minns kort", async () => {
    const { publicRaceResponse } = await import("./public-race-gate");
    state.cookie = "ogiltig-kaka-minns";
    await publicRaceResponse(raceId, () => Response.json({}));
    await publicRaceResponse(raceId, () => Response.json({}));
    expect(state.authCalls).toBe(1);
    expect(state.admits).toBe(2);
  });

  it("högst åtta kontroller pågår samtidigt; resten ställs i den publika kön utan databasfråga", async () => {
    const { hasVerifiedRaceStaffSession } = await import("./public-race-gate");
    state.cookie = "flod-kaka-0";
    state.hold = true;
    const first = Array.from({ length: 8 }, (_, i) => { state.cookie = `flod-kaka-${i}`; return hasVerifiedRaceStaffSession(raceId); });
    await new Promise(resolve => setTimeout(resolve, 0));
    state.cookie = "flod-kaka-extra";
    expect(await hasVerifiedRaceStaffSession(raceId)).toBe(false);
    expect(state.authCalls).toBe(8);
    state.hold = false; state.release?.(); state.gate = undefined;
    await Promise.all(first);
  });

  it("utan kaka ställs anropet i kön utan att databasen frågas", async () => {
    const { publicRaceResponse } = await import("./public-race-gate");
    await publicRaceResponse(raceId, () => Response.json({}));
    expect(state.admits).toBe(1);
    expect(state.authCalls).toBe(0);
  });
});
