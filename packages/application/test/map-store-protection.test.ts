import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  lifecycleKeepDays, lifecycleRules, parseStoreCopyStatus, parseVersioning, protectedLifecycleXml, protectStore, readStoreProtection,
  riskyLifecycleRules, storeKeepDeletedDays, storeProtectionLines, storeProtectionProblem, storeProtectionSettingsProblems, versioningXml,
  type StoreCopyStatus, type StoreProtectionReading
} from "../src/map-store-protection";
import { serverProblems, serverWatchSettings, weeklyReport, type ServerSnapshot } from "../src/server-report";

/** ADR-0229 tillägg 2026-12-06 («Skydd för förrådet»): versionerna, livscykeln, kopians status och larmet. */
const HOUR = 3_600_000;
const now = new Date("2026-12-06T12:00:00Z");
const connection = { endpoint: "https://hel1.your-objectstorage.com", bucket: "otid-test", region: "hel1", accessKey: "AK", secretKey: "SK" };
const RAW_LASER_RULE = "<Rule><ID>ra-laserdata-8-dygn</ID><Filter><Prefix>raw-laser/</Prefix></Filter><Status>Enabled</Status>" +
  "<Expiration><Days>8</Days></Expiration></Rule>";

describe("inställningen", () => {
  it("har förvalet 30 dygn och säger till om fel värden", () => {
    expect(storeKeepDeletedDays({})).toBe(30);
    expect(storeKeepDeletedDays({ OTID_STORE_KEEP_DELETED_DAYS: "45" })).toBe(45);
    expect(storeKeepDeletedDays({ OTID_STORE_KEEP_DELETED_DAYS: "0" })).toBe(30);
    expect(storeProtectionSettingsProblems({ OTID_STORE_KEEP_DELETED_DAYS: "x" })).toHaveLength(1);
    expect(storeProtectionSettingsProblems({ OTID_STORE_KEEP_DELETED_DAYS: "7" })).toEqual([]);
  });
});

describe("XML för versioner och livscykel", () => {
  it("läser versionernas läge", () => {
    expect(parseVersioning('<VersioningConfiguration xmlns="x"><Status>Enabled</Status></VersioningConfiguration>')).toBe("Enabled");
    expect(parseVersioning("<VersioningConfiguration><Status>Suspended</Status></VersioningConfiguration>")).toBe("Suspended");
    expect(parseVersioning('<VersioningConfiguration xmlns="x"/>')).toBe("Off");
    expect(versioningXml()).toContain("<Status>Enabled</Status>");
  });

  it("lägger O-Tids regler och behåller andra regler oförändrade", () => {
    const existing = `<LifecycleConfiguration>${RAW_LASER_RULE}<Rule><ID>otid-behall-borttaget</ID><Status>Enabled</Status>` +
      "<NoncurrentVersionExpiration><NoncurrentDays>5</NoncurrentDays></NoncurrentVersionExpiration></Rule></LifecycleConfiguration>";
    const xml = protectedLifecycleXml(existing, 30);
    expect(lifecycleRules(xml).map(rule => rule.id)).toEqual(["otid-behall-borttaget", "otid-raderingsmarkorer", "otid-ra-laserdata",
      "ra-laserdata-8-dygn"]);
    expect(xml).toContain(RAW_LASER_RULE);
    expect(lifecycleKeepDays(xml)).toBe(30);
    expect(xml).toContain("<Filter><Prefix></Prefix></Filter>");
    expect(xml).toContain("<ExpiredObjectDeleteMarker>true</ExpiredObjectDeleteMarker>");
    expect(xml).toMatch(/<ID>otid-ra-laserdata<\/ID><Filter><Prefix>raw-laser\/<\/Prefix><\/Filter>.*<NoncurrentDays>1<\/NoncurrentDays>/);
    // Bara NoncurrentDays (Hetzner stöder inte NewerNoncurrentVersions).
    expect(xml).not.toContain("NewerNoncurrentVersions");
    expect(() => protectedLifecycleXml(null, 0)).toThrow();
  });

  it("utan regel eller med avstängd regel sparas versionerna för alltid", () => {
    expect(lifecycleKeepDays(null)).toBeNull();
    expect(lifecycleKeepDays(protectedLifecycleXml(null, 30).replace("<Status>Enabled</Status>", "<Status>Disabled</Status>"))).toBeNull();
  });

  it("varnar för regler som tar bort aktuellt kartinnehåll", () => {
    const risky = "<Rule><ID>allt-90</ID><Filter><Prefix></Prefix></Filter><Status>Enabled</Status><Expiration><Days>90</Days></Expiration></Rule>";
    expect(riskyLifecycleRules(`<LifecycleConfiguration>${RAW_LASER_RULE}${risky}</LifecycleConfiguration>`)).toEqual(["allt-90"]);
    expect(riskyLifecycleRules(protectedLifecycleXml(null, 30))).toEqual([]);
  });
});

describe("anropen mot bucketen", () => {
  /** En falsk objektlagring som håller versionernas läge och livscykeln. */
  function fakeBucket(initialLifecycle: string | null) {
    let versioning = '<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"/>';
    let lifecycle = initialLifecycle;
    const calls: { method: string; url: string; headers: Record<string, string>; body?: string }[] = [];
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      const headers = init?.headers as Record<string, string>;
      const body = typeof init?.body === "string" ? init.body : undefined;
      calls.push({ method: init?.method ?? "GET", url, headers, ...(body !== undefined ? { body } : {}) });
      const xml = (text: string, status = 200) => new Response(text, { status });
      if (url.endsWith("?versioning")) {
        if (init?.method === "PUT") { versioning = body!; return xml(""); }
        return xml(versioning);
      }
      if (url.endsWith("?lifecycle")) {
        if (init?.method === "PUT") { lifecycle = body!; return xml(""); }
        return lifecycle ? xml(lifecycle) : xml("<Error><Code>NoSuchLifecycleConfiguration</Code></Error>", 404);
      }
      return xml("<Error><Code>NoSuchKey</Code></Error>", 404);
    }) as typeof fetch;
    return { fetcher, calls };
  }

  it("protect slår på versionerna, lägger reglerna (med Content-MD5 och signerad kropp) och läser tillbaka", async () => {
    const bucket = fakeBucket(`<LifecycleConfiguration>${RAW_LASER_RULE}</LifecycleConfiguration>`);
    expect(await readStoreProtection(connection, { fetch: bucket.fetcher, now: () => now }))
      .toEqual({ versioning: "Off", keepDeletedDays: null, riskyRules: [] });
    const result = await protectStore(connection, 30, { fetch: bucket.fetcher, now: () => now });
    expect(result).toEqual({ versioning: "Enabled", keepDeletedDays: 30, riskyRules: [] });
    const puts = bucket.calls.filter(call => call.method === "PUT");
    expect(puts.map(call => call.url)).toEqual(["https://hel1.your-objectstorage.com/otid-test?versioning",
      "https://hel1.your-objectstorage.com/otid-test?lifecycle"]);
    for (const put of puts) {
      expect(put.headers["content-md5"]).toBe(createHash("md5").update(put.body!).digest("base64"));
      expect(put.headers["x-amz-content-sha256"]).toBe(createHash("sha256").update(put.body!).digest("hex"));
      expect(put.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AK\/20261206\/hel1\/s3\/aws4_request, SignedHeaders=content-md5;content-type;host;/);
      expect(put.headers.authorization).not.toContain("SK");
    }
    expect(puts[1]!.body).toContain(RAW_LASER_RULE);
  });

  it("ger lagringens felkod utan nycklar", async () => {
    const denied = (async () => new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 })) as unknown as typeof fetch;
    await expect(readStoreProtection(connection, { fetch: denied })).rejects.toThrow("Förrådet: läsningen av versionerna misslyckades (403 AccessDenied)");
  });
});

const copy = (overrides: Partial<StoreCopyStatus> = {}): StoreCopyStatus => ({
  at: new Date(now.getTime() - 9 * HOUR), result: "ok", detail: "klar", lastOkAt: new Date(now.getTime() - 9 * HOUR), objects: 2217,
  bytes: 8.9 * 1024 ** 3, remaining: 0, failures: 0, ...overrides
});
const reading = (overrides: Partial<StoreProtectionReading> = {}): StoreProtectionReading => ({
  versioning: "Enabled", keepDeletedDays: 30, error: null, copy: copy(), ...overrides
});

describe("kopians status (deploy/store-copy.sh)", () => {
  it("läser raden som skriptet skriver", () => {
    const status = parseStoreCopyStatus("1796591611\tfail\t0 av 1 nya kopierade, 1 fel\t1796591595\t2\t350000\t1\t3\n");
    expect(status).toMatchObject({ result: "fail", objects: 2, bytes: 350000, remaining: 1, failures: 3 });
    expect(status!.at.toISOString()).toBe(new Date(1796591611 * 1000).toISOString());
    expect(status!.lastOkAt!.toISOString()).toBe(new Date(1796591595 * 1000).toISOString());
    expect(parseStoreCopyStatus("1796591611\toff\tIngen kopia\t\t\t\t\t0")).toMatchObject({ result: "off", lastOkAt: null, objects: null });
    expect(parseStoreCopyStatus("skräp")).toBeNull();
    expect(parseStoreCopyStatus("1796591611\tkanske\tx")).toBeNull();
  });
});

describe("larmet och raderna", () => {
  it("är tyst när versionerna är på och kopian lyckats nyss, och när kopian inte är inställd", () => {
    expect(storeProtectionProblem(reading(), now)).toBeNull();
    expect(storeProtectionProblem(reading({ copy: null }), now)).toBeNull();
    expect(storeProtectionProblem(reading({ copy: copy({ result: "off", lastOkAt: null }) }), now)).toBeNull();
    // Versionerna kunde inte läsas: förrådets eget larm (STORE) säger det.
    expect(storeProtectionProblem(reading({ versioning: null, error: "nätfel" }), now)).toBeNull();
  });

  it("larmar när versionerna är av eller pausade", () => {
    expect(storeProtectionProblem(reading({ versioning: "Off" }), now)).toContain("Versionerna i bucketen är av");
    expect(storeProtectionProblem(reading({ versioning: "Suspended" }), now)).toContain("pausade");
  });

  it("larmar när kopian inte lyckats på två dygn, men inte under tävlingsdygnets paus", () => {
    const old = new Date(now.getTime() - 49 * HOUR);
    expect(storeProtectionProblem(reading({ copy: copy({ lastOkAt: new Date(now.getTime() - 47 * HOUR), result: "fail" }) }), now)).toBeNull();
    expect(storeProtectionProblem(reading({ copy: copy({ lastOkAt: old, result: "fail", detail: "Förrådet kunde inte listas" }) }), now))
      .toContain("inte lyckats sedan");
    expect(storeProtectionProblem(reading({ copy: copy({ lastOkAt: old, result: "partial", remaining: 12 }) }), now)).toContain("12 objekt kvar");
    expect(storeProtectionProblem(reading({ copy: copy({ lastOkAt: old, result: "raceday" }) }), now)).toBeNull();
    expect(storeProtectionProblem(reading({ copy: copy({ lastOkAt: null, result: "fail", failures: 2 }) }), now)).toBeNull();
    expect(storeProtectionProblem(reading({ copy: copy({ lastOkAt: null, result: "fail", failures: 3, detail: "restic-förrådet nås inte" }) }), now))
      .toContain("aldrig lyckats (3 försök i rad)");
  });

  it("skriver läget för rapporten och status", () => {
    expect(storeProtectionLines(reading()).join("\n")).toMatch(/Versioner i bucketen: på; borttaget och överskrivet sparas 30 dygn[\s\S]*senast lyckad .*2217 objekt, 8,9 GB/);
    expect(storeProtectionLines(reading({ versioning: "Off", copy: null })).join("\n")).toMatch(/AV \(kör map-store protect\)[\s\S]*inte inställd/);
    expect(storeProtectionLines(reading({ keepDeletedDays: null }))[0]).toContain("sparas för alltid");
  });
});

describe("i serverns bevakning", () => {
  const settings = serverWatchSettings({});
  const snapshot = (overrides: Partial<ServerSnapshot>): ServerSnapshot => ({
    at: now, disk: null, memory: null, load: null,
    database: { totalBytes: 0, mapBytes: 0, imageBytes: 0, printBytes: 0 }, maps: { storedBytes: 0, quotaBytes: null }, backups: null, monitor: null,
    counts: { accounts: 0, accountsNew: 0, clubs: 0, events: 0, races: 0, upcomingRaces: 0, upcomingPublished: 0, upcomingEntries: 0, upcomingMaxEntries: 0 },
    ...overrides
  });

  it("larmar STORE_PROTECTION bara när förrådet är i bruk och svarar", () => {
    const off = reading({ versioning: "Off" });
    expect(serverProblems(snapshot({ store: { error: null }, storeProtection: off }), settings).get("STORE_PROTECTION")).toContain("Versionerna");
    expect(serverProblems(snapshot({ store: null, storeProtection: off }), settings).has("STORE_PROTECTION")).toBe(false);
    expect(serverProblems(snapshot({ store: { error: "403" }, storeProtection: off }), settings).has("STORE_PROTECTION")).toBe(false);
  });

  it("veckorapporten visar versionerna och kopian", () => {
    const report = weeklyReport(snapshot({ store: { error: null }, storeProtection: reading() }),
      { samples: [], log: [] }, settings, "otid.test");
    expect(report.text).toContain("Versioner i bucketen: på");
    expect(report.text).toContain("Kopia utanför servern: senast lyckad");
  });
});
