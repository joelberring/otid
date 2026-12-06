import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { signS3, type ArchiveConnection } from "./map-archive-store";

/**
 * ADR-0229 tillägg 2026-12-06 («Skydd för förrådet»): versioner i bucketen och kopian utanför servern.
 *
 * - **Versioner:** `map-store protect` slår på bucketens versionshantering (PutBucketVersioning) och lägger livscykelregler
 *   (PutBucketLifecycleConfiguration) som tar bort icke-aktuella versioner efter `OTID_STORE_KEEP_DELETED_DAYS` dygn (förval 30)
 *   och ensamma raderingsmarkörer. Hetzner Object Storage stöder båda (för NoncurrentVersionExpiration bara `NoncurrentDays`).
 *   Andra regler i bucketen (t.ex. `raw-laser/` efter 8 dygn, docs/drift.md) behålls; anropet ersätter annars hela listan.
 * - **Kopian:** backuptjänsten (`deploy/store-copy.sh`) skriver `.store-copy-status` i backup-katalogen, som webben läser här.
 *
 * Samma signering (AWS Signature Version 4) som förrådet; inget SDK.
 */
type Env = Partial<Record<string, string | undefined>>;
const HOUR = 60 * 60_000;

export const DEFAULT_KEEP_DELETED_DAYS = 30;
/** Larm när kopian utanför servern inte lyckats på så här länge. */
export const STORE_COPY_ALERT_HOURS = 48;
/** Larm när kopian aldrig lyckats och så här många körningar i rad misslyckats (nattens försök görs varje timme i fönstret). */
const STORE_COPY_ALERT_FAILURES = 3;

/** Reglerna som O-Tid äger i bucketens livscykel (känns igen på id:t). */
export const RULE_KEEP = "otid-behall-borttaget";
export const RULE_MARKERS = "otid-raderingsmarkorer";
export const RULE_RAW_LASER = "otid-ra-laserdata";
const OWN_RULES = new Set([RULE_KEEP, RULE_MARKERS, RULE_RAW_LASER]);

/** `OTID_STORE_KEEP_DELETED_DAYS`: dygn som borttagna och överskrivna versioner (och borttaget i kopian) sparas, 1–3650. */
export function storeKeepDeletedDays(env: Env = process.env): number {
  const raw = env.OTID_STORE_KEEP_DELETED_DAYS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_KEEP_DELETED_DAYS;
  const days = Number(raw);
  return days >= 1 && days <= 3650 ? days : DEFAULT_KEEP_DELETED_DAYS;
}

export function storeProtectionSettingsProblems(env: Env): string[] {
  const raw = env.OTID_STORE_KEEP_DELETED_DAYS?.trim();
  if (raw && (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 3650)) {
    return [`OTID_STORE_KEEP_DELETED_DAYS ska vara ett heltal 1–3650; förvalet ${DEFAULT_KEEP_DELETED_DAYS} gäller`];
  }
  return [];
}

// ---- XML

export type VersioningState = "Enabled" | "Suspended" | "Off";

export function versioningXml(): string {
  return '<?xml version="1.0" encoding="UTF-8"?><VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
    "<Status>Enabled</Status></VersioningConfiguration>";
}

/** Svaret på GetBucketVersioning: utan `<Status>` har versionerna aldrig slagits på. */
export function parseVersioning(xml: string): VersioningState {
  const status = /<Status>\s*([A-Za-z]+)\s*<\/Status>/.exec(xml)?.[1];
  return status === "Enabled" || status === "Suspended" ? status : "Off";
}

export interface LifecycleRule { readonly id: string | null; readonly xml: string }

/** Reglerna i en livscykel (GetBucketLifecycleConfiguration), som de står. */
export function lifecycleRules(xml: string | null): LifecycleRule[] {
  if (!xml) return [];
  return [...xml.matchAll(/<Rule>[\s\S]*?<\/Rule>/g)].map(match => ({
    id: /<ID>([^<]*)<\/ID>/.exec(match[0])?.[1]?.trim() ?? null,
    xml: match[0]
  }));
}

const ruleXml = (id: string, prefix: string, body: string) =>
  `<Rule><ID>${id}</ID><Filter><Prefix>${prefix}</Prefix></Filter><Status>Enabled</Status>${body}</Rule>`;

/**
 * Livscykeln efter `protect`: O-Tids regler (nya värden) och alla andra regler oförändrade.
 * - hela bucketen: icke-aktuella versioner bort efter `keepDays` dygn;
 * - hela bucketen: en raderingsmarkör som är ensam kvar tas bort (Hetzners exempel har den i en egen regel);
 * - `raw-laser/` (rå laserdata, PLAN.md steg M6): aktuella efter 8 dygn och icke-aktuella efter 1 dygn, så att versionerna inte
 *   sparar stora LAZ-filer en månad. Den kortaste regeln gäller där reglerna överlappar.
 */
export function protectedLifecycleXml(existing: string | null, keepDays: number): string {
  if (!Number.isInteger(keepDays) || keepDays < 1) throw new Error("Ogiltigt antal dygn");
  const kept = lifecycleRules(existing).filter(rule => !rule.id || !OWN_RULES.has(rule.id)).map(rule => rule.xml);
  const own = [
    ruleXml(RULE_KEEP, "", `<NoncurrentVersionExpiration><NoncurrentDays>${keepDays}</NoncurrentDays></NoncurrentVersionExpiration>`),
    ruleXml(RULE_MARKERS, "", "<Expiration><ExpiredObjectDeleteMarker>true</ExpiredObjectDeleteMarker></Expiration>"),
    ruleXml(RULE_RAW_LASER, "raw-laser/", "<Expiration><Days>8</Days></Expiration>" +
      "<NoncurrentVersionExpiration><NoncurrentDays>1</NoncurrentDays></NoncurrentVersionExpiration>")
  ];
  return `<?xml version="1.0" encoding="UTF-8"?><LifecycleConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">` +
    `${[...own, ...kept].join("")}</LifecycleConfiguration>`;
}

/** Dygnen i O-Tids regel för borttagna versioner, eller null när regeln saknas eller är avstängd. */
export function lifecycleKeepDays(xml: string | null): number | null {
  const rule = lifecycleRules(xml).find(candidate => candidate.id === RULE_KEEP);
  if (!rule || !/<Status>\s*Enabled\s*<\/Status>/.test(rule.xml)) return null;
  const days = /<NoncurrentVersionExpiration>[\s\S]*?<NoncurrentDays>(\d+)<\/NoncurrentDays>/.exec(rule.xml)?.[1];
  return days ? Number(days) : null;
}

/**
 * Andra påslagna regler som tar bort *aktuella* objekt utanför `raw-laser/` (Expiration med Days eller Date). Kartinnehållet ska
 * aldrig ha en sådan regel (docs/drift.md); `map-store status` varnar.
 */
export function riskyLifecycleRules(xml: string | null): string[] {
  return lifecycleRules(xml).filter(rule => !(rule.id && OWN_RULES.has(rule.id)))
    .filter(rule => /<Status>\s*Enabled\s*<\/Status>/.test(rule.xml) && /<Expiration>[\s\S]*?<(Days|Date)>/.test(rule.xml))
    .filter(rule => !(/<Prefix>raw-laser\/[^<]*<\/Prefix>/.test(rule.xml)))
    .map(rule => rule.id ?? "(utan id)");
}

// ---- Anropen mot bucketen

const REQUEST_TIMEOUT_MS = 30_000;
const hex = (data: string) => createHash("sha256").update(data).digest("hex");

type BucketOptions = { fetch?: typeof fetch; now?: () => Date };

/** Ett anrop på bucketens inställning (`?versioning` eller `?lifecycle`). Ger status och kropp. */
async function bucketCall(connection: ArchiveConnection, method: "GET" | "PUT", subresource: "versioning" | "lifecycle",
  body: string | undefined, options: BucketOptions): Promise<{ status: number; text: string }> {
  const url = new URL(`${connection.endpoint}/${connection.bucket}?${subresource}`);
  const extra: Record<string, string> = body === undefined ? {} : {
    "content-type": "application/xml",
    "content-md5": createHash("md5").update(body).digest("base64")
  };
  const headers = signS3({ method, url, payloadSha256: hex(body ?? ""), region: connection.region, accessKey: connection.accessKey,
    secretKey: connection.secretKey, now: options.now?.() ?? new Date(), headers: extra });
  const response = await (options.fetch ?? fetch)(url, { method, headers, ...(body === undefined ? {} : { body }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return { status: response.status, text: await response.text() };
}

function bucketError(what: string, result: { status: number; text: string }): Error {
  const code = /<Code>([A-Za-z0-9]{1,60})<\/Code>/.exec(result.text.slice(0, 2000))?.[1];
  return new Error(`Förrådet: ${what} misslyckades (${result.status}${code ? ` ${code}` : ""})`);
}

export interface StoreProtection {
  readonly versioning: VersioningState;
  /** O-Tids regel för borttagna versioner (dygn), null = saknas. */
  readonly keepDeletedDays: number | null;
  /** Andra regler som tar bort aktuella objekt utanför raw-laser/. */
  readonly riskyRules: readonly string[];
}

/** Läser versionerna och livscykeln (två GET, ändrar ingenting). */
export async function readStoreProtection(connection: ArchiveConnection, options: BucketOptions = {}): Promise<StoreProtection> {
  const versioning = await bucketCall(connection, "GET", "versioning", undefined, options);
  if (versioning.status !== 200) throw bucketError("läsningen av versionerna", versioning);
  const lifecycle = await bucketCall(connection, "GET", "lifecycle", undefined, options);
  if (lifecycle.status !== 200 && !(lifecycle.status === 404 && /NoSuchLifecycleConfiguration/.test(lifecycle.text))) {
    throw bucketError("läsningen av livscykeln", lifecycle);
  }
  const xml = lifecycle.status === 200 ? lifecycle.text : null;
  return { versioning: parseVersioning(versioning.text), keepDeletedDays: lifecycleKeepDays(xml), riskyRules: riskyLifecycleRules(xml) };
}

/** Slår på versionerna och lägger O-Tids livscykelregler (behåller andra). Ger läget efteråt. */
export async function protectStore(connection: ArchiveConnection, keepDays: number, options: BucketOptions = {}): Promise<StoreProtection> {
  const put = await bucketCall(connection, "PUT", "versioning", versioningXml(), options);
  if (put.status !== 200) throw bucketError("påslagningen av versionerna", put);
  const current = await bucketCall(connection, "GET", "lifecycle", undefined, options);
  if (current.status !== 200 && !(current.status === 404 && /NoSuchLifecycleConfiguration/.test(current.text))) {
    throw bucketError("läsningen av livscykeln", current);
  }
  const lifecycle = await bucketCall(connection, "PUT", "lifecycle", protectedLifecycleXml(current.status === 200 ? current.text : null, keepDays), options);
  if (lifecycle.status !== 200) throw bucketError("livscykelreglerna", lifecycle);
  return readStoreProtection(connection, options);
}

// ---- Kopian utanför servern (skriven av deploy/store-copy.sh)

export type StoreCopyResult = "ok" | "partial" | "raceday" | "fail" | "off";
export interface StoreCopyStatus {
  readonly at: Date;
  readonly result: StoreCopyResult;
  readonly detail: string;
  /** Senaste körningen som blev klar utan fel (allt kopierat). */
  readonly lastOkAt: Date | null;
  readonly objects: number | null;
  readonly bytes: number | null;
  readonly remaining: number | null;
  readonly failures: number;
}

const RESULTS = new Set<StoreCopyResult>(["ok", "partial", "raceday", "fail", "off"]);
const optionalNumber = (value: string | undefined) => value !== undefined && /^\d+$/.test(value) ? Number(value) : null;

/** `<epok>\t<resultat>\t<text>\t<senast lyckad epok>\t<objekt>\t<byte>\t<kvar>\t<misslyckade i rad>`. */
export function parseStoreCopyStatus(text: string): StoreCopyStatus | null {
  const [epoch, result, detail = "", lastOk, objects, bytes, remaining, failures] = text.trim().split("\n")[0]!.split("\t");
  const at = Number(epoch);
  if (!epoch || !Number.isFinite(at) || !RESULTS.has(result as StoreCopyResult)) return null;
  const last = optionalNumber(lastOk);
  return { at: new Date(at * 1000), result: result as StoreCopyResult, detail: detail.slice(0, 300), lastOkAt: last ? new Date(last * 1000) : null,
    objects: optionalNumber(objects), bytes: optionalNumber(bytes), remaining: optionalNumber(remaining),
    failures: result === "fail" ? Math.max(1, optionalNumber(failures) ?? 1) : 0 };
}

export async function readStoreCopyStatus(backupDir: string): Promise<StoreCopyStatus | null> {
  try { return parseStoreCopyStatus(await readFile(join(backupDir, ".store-copy-status"), "utf8")); }
  catch { return null; }
}

// ---- Bevakningen

/** Förrådets skydd i serverns mätning. `versioning` null = kunde inte läsas (`error`). */
export interface StoreProtectionReading {
  readonly versioning: VersioningState | null;
  readonly keepDeletedDays: number | null;
  readonly error: string | null;
  /** Null när backupkatalogen inte har någon status (kopian aldrig körd eller äldre backupavbildning). */
  readonly copy: StoreCopyStatus | null;
}

/** Problemet för larmet (sorten STORE_PROTECTION), eller null. Bara när förrådet är i bruk. */
export function storeProtectionProblem(reading: StoreProtectionReading, now: Date): string | null {
  const parts: string[] = [];
  if (reading.versioning !== null && reading.versioning !== "Enabled") {
    parts.push(`Versionerna i bucketen är ${reading.versioning === "Suspended" ? "pausade" : "av"} medan förrådet är i bruk: ett borttaget eller ` +
      "överskrivet objekt går inte att hämta tillbaka.");
  }
  const copy = reading.copy;
  if (copy && copy.result !== "off" && copy.result !== "raceday") {
    if (copy.lastOkAt && now.getTime() - copy.lastOkAt.getTime() > STORE_COPY_ALERT_HOURS * HOUR) {
      parts.push(`Kopian av förrådet utanför servern har inte lyckats sedan ${dateText(copy.lastOkAt)}` +
        `${copy.result === "fail" ? ` (senast: ${copy.detail})` : copy.remaining ? ` (${copy.remaining} objekt kvar)` : ""}.`);
    } else if (!copy.lastOkAt && copy.result === "fail" && copy.failures >= STORE_COPY_ALERT_FAILURES) {
      parts.push(`Kopian av förrådet utanför servern har aldrig lyckats (${copy.failures} försök i rad): ${copy.detail}`);
    }
  }
  return parts.length > 0 ? parts.join(" ").slice(0, 400) : null;
}

/** Raderna i veckorapporten och `map-store status`. */
export function storeProtectionLines(reading: StoreProtectionReading): string[] {
  const lines: string[] = [];
  if (reading.versioning === null) lines.push(`- Versioner i bucketen: kunde inte läsas (${reading.error ?? "okänt fel"}).`);
  else if (reading.versioning === "Enabled") {
    lines.push(`- Versioner i bucketen: på; ${reading.keepDeletedDays ? `borttaget och överskrivet sparas ${reading.keepDeletedDays} dygn`
      : "ingen regel tar bort gamla versioner (de sparas för alltid och kostar; kör map-store protect)"}.`);
  } else lines.push(`- Versioner i bucketen: ${reading.versioning === "Suspended" ? "PAUSADE" : "AV"} (kör map-store protect).`);
  const copy = reading.copy;
  if (!copy || copy.result === "off") lines.push("- Kopia utanför servern: inte inställd (RESTIC_REPOSITORY saknas eller backuptjänsten har inte kört den).");
  else {
    const size = copy.objects !== null ? ` ${copy.objects} objekt${copy.bytes !== null ? `, ${(copy.bytes / 1024 ** 3).toFixed(1).replace(".", ",")} GB` : ""}` : "";
    const left = copy.remaining ? `, ${copy.remaining} kvar att kopiera` : "";
    const last = copy.lastOkAt ? `senast lyckad ${dateText(copy.lastOkAt)}` : "aldrig lyckad ännu";
    const state = copy.result === "fail" ? `; senaste körningen MISSLYCKADES ${dateText(copy.at)}: ${copy.detail}`
      : copy.result === "raceday" ? `; pausad för tävlingsdygnet ${dateText(copy.at)}` : copy.result === "partial" ? `; senaste natten hann inte allt (${dateText(copy.at)})` : "";
    lines.push(`- Kopia utanför servern: ${last}${size ? ` (${size.trim()}${left})` : left}${state}.`);
  }
  return lines;
}

function dateText(value: Date): string {
  return value.toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "short" });
}

