import { describe, expect, it, vi } from "vitest";
import { raceAdministratorRoute } from "./race-administrator-route-handlers";
import { db, id, environment, dependencies, token } from "./race-administrator-route-test-helpers";

// Ägaren 2026-12-07: «Ladda ned för MeOS» fungerade inte – routen nekade all frågesträng (400) så ?format=meos nådde aldrig exporten.
const get = (search: string) => new Request(`https://otid.example/api/admin/races/${id}/administrator/start-list-export${search}`, {
  method: "GET", headers: { origin: environment.O_TID_PUBLIC_ORIGIN, cookie: `__Host-otid-organizer-session=${token}` } });

describe("startlistan som IOF XML: vanlig och till MeOS", () => {
  it("tar ?format=meos men ingen annan frågesträng", async () => {
    const startListExport = vi.fn(async () => ({ status: "exported" as const, xml: "<StartList/>", snapshotVersion: 1 }));
    const services = { ...dependencies(), startListExport };
    const action = { kind: "start-list-export" as const };
    const meos = await raceAdministratorRoute(db, get("?format=meos"), id, action, services, environment);
    expect(meos.status).toBe(200);
    expect(meos.headers.get("content-disposition")).toContain("meos-startlista.xml");
    expect(startListExport).toHaveBeenLastCalledWith(db, expect.objectContaining({ raceId: id, meos: true }));
    const plain = await raceAdministratorRoute(db, get(""), id, action, services, environment);
    expect(plain.status).toBe(200);
    expect(startListExport).toHaveBeenLastCalledWith(db, expect.not.objectContaining({ meos: true }));
    for (const search of ["?format=xml", "?format=meos&x=1", "?foo=bar"]) {
      expect((await raceAdministratorRoute(db, get(search), id, action, services, environment)).status).toBe(400);
    }
  });
});
