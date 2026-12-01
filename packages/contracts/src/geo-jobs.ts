import { z } from "zod";

/**
 * ADR-0219 K5 (ägaren 2026-11-08): geo-arbetarens jobb. Ett Karttapullautin-jobb gäller laserrutor från Lantmäteriet (hämtade
 * med kontots egna uppgifter genom servern) och några av Karttapullautins inställningar. Resultatet blir ett underlag (bilden)
 * och filer med kurvor, branter och formlinjer som kan läsas in som kandidater.
 */
export const GEO_JOB_MAX_TILES = 25;
/** Motor för kurvor, formlinjer och vegetation: O-Tids egen motor (`otidgeo`, förval) eller Karttapullautin utan bildmotor (`pullautin`). */
export const GEO_JOB_ENGINES = ["otidgeo", "pullautin"] as const;
export type GeoJobEngine = typeof GEO_JOB_ENGINES[number];
/** Karttapullautins och O-Tid-motorns inställningar som får ändras, med rimliga gränser. */
export const PULLAUTIN_SETTINGS = {
  contour_interval: [1, 10], formline: [0, 3], formlinesteepness: [0, 2], smoothing: [0.2, 3], curviness: [0, 3], knolls: [0, 3],
  cliff1: [0.5, 5], cliff2: [0.5, 10], cliffsteepfactor: [0, 2], yellowheight: [0, 3], greenground: [0, 3], greenhigh: [0, 10],
  undergrowth: [0, 2],
  // Ägaren 2026-11-11 («tror inställningarna för gröna ytor blir fel»): hur mycket kronorna väger in i grönt, och en faktor
  // på gränserna för grönt (`greenshades` i Karttapullautin, inverterad i otidgeo; större faktor ger mindre grönt i båda).
  topweight: [0, 1], greenscale: [0.3, 3],
  // Ägaren 2026-11-11–12 (reglage för värdena som lärts av kartorna; inte Karttapullautins, läses av geo-arbetaren):
  // andelen låg vegetation för gult (förval 0,5 i KP / 0,63 i otidgeo), andelen träffar 1–3 m för grönt (0,08), andelen av ringen som ska ligga
  // lägre än en liten kulle (0,8), och berg i dagen ur lasern: 0 tas inte med, 1 utan förslag (förval), 2 föreslås som 214.
  openshare: [0.2, 0.9], denseshare: [0.02, 0.3], knollshare: [0.5, 1], rock: [0, 2],
  // Ägaren 2026-11-13 (sprintkartor): belagd yta ur laserns intensitet (`belagt.dxf`); 0 tas inte med (förval), 1 tas med.
  paved: [0, 1],
  // Etapp G4B: O-Tids egen motor (`otidgeo`): minsta kurvring/avstånd, formlinjeregler, vegetationsutjämning och valfri 2 m
  // översiktsbild (`overview`: 1 = på, förval i otidgeo; 0 = av). Ägaren 2026-11-30 (rena kurvor med detaljerna där det
  // händer): `profile` är kurvprofilen 0–4 (mycket detaljerad … mycket generaliserad) och `form_rise` hur hög en nos, svacka
  // eller kulle ska vara (m) för att synas i kurvorna. `smooth_m` och `taubin` finns inte längre (äldre jobb läses ändå).
  profile: [0, 4], form_rise: [0.2, 3], min_loop_area: [5, 300], min_clearance: [0, 4],
  formline_gap: [2, 20], formline_max_slope: [6, 35], veg_smooth: [0, 3], overview: [0, 1]
} as const satisfies Record<string, readonly [number, number]>;

/** otidgeos kurvprofiler i ordning (`settings.profile` 0–4). */
export const OTIDGEO_PROFILES = ["very-detailed", "detailed", "normal", "generalized", "very-generalized"] as const;
export type OtidgeoProfile = typeof OTIDGEO_PROFILES[number];

/** `smooth_m` i jobb från före 2026-11-30, för att «Kör om» ska hitta profilen (skog, sprint). */
const LEGACY_OTIDGEO_SMOOTH: Readonly<Record<string, OtidgeoProfile>> = {
  "0.62": "very-detailed", "0.76": "detailed", "1.42": "generalized", "2.1": "very-generalized",
  "0.45": "very-detailed", "0.56": "detailed", "1.05": "generalized", "1.55": "very-generalized"
};

/** Kurvprofilen för ett otidgeo-jobb: `settings.profile`, annars ur äldre `smooth_m`, annars Normal. */
export function otidgeoProfileOf(settings: Readonly<Record<string, number | undefined>>): OtidgeoProfile {
  const index = settings.profile;
  if (typeof index === "number" && Number.isFinite(index)) return OTIDGEO_PROFILES[Math.max(0, Math.min(4, Math.round(index)))]!;
  const legacy = typeof settings.smooth_m === "number" ? LEGACY_OTIDGEO_SMOOTH[String(settings.smooth_m)] : undefined;
  return legacy ?? "normal";
}

const settingsSchema = z.record(z.string(), z.number().finite()).superRefine((value, context) => {
  for (const [key, number] of Object.entries(value)) {
    const range = (PULLAUTIN_SETTINGS as Record<string, readonly [number, number]>)[key];
    if (!range) context.addIssue({ code: "custom", message: `Okänd inställning ${key}` });
    else if (number < range[0] || number > range[1]) context.addIssue({ code: "custom", message: `${key} ska vara ${range[0]}–${range[1]}` });
  }
});

const tileSchema = z.object({
  id: z.string().min(1).max(200),
  href: z.string().url().max(2000),
  bbox: z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()]).nullable(),
  epsg: z.number().int().min(1).max(999999).nullable(),
  /** Skanningens datum ur sökningen (för hur gamla hyggena var när lasern flögs). */
  datetime: z.string().max(40).nullable().optional()
}).strict();

/**
 * Grundkartan G1 (ägaren 2026-11-10): laserdatan klipps till kartans område innan Karttapullautin körs. Rutan är i laserns
 * koordinater (SWEREF 99 TM, meter) och har redan marginalen runt området med; högst 12 km i sida.
 */
export const GEO_CLIP_MARGIN_M = 50;
const clipSchema = z.object({ minX: z.number().finite(), minY: z.number().finite(), maxX: z.number().finite(), maxY: z.number().finite() }).strict()
  .refine(box => box.maxX - box.minX >= 20 && box.maxY - box.minY >= 20, "Klipprutan är för liten")
  .refine(box => box.maxX - box.minX <= 12_000 && box.maxY - box.minY <= 12_000, "Klipprutan är för stor");
export type GeoClip = z.infer<typeof clipSchema>;

/**
 * Grundkartan G8 (ägaren 2026-11-10): Lantmäteriets kommunvisa vektorprodukter som geo-arbetaren läser till kandidater:
 * Marktäcke (vatten, öppen mark, åker, sankmark) och Byggnad. `href` är zip-filen hos Lantmäteriet.
 */
// Ägaren 2026-11-16: Fastighetsindelning (fastighetsytorna) för tomterna; bara geometrin används, inga beteckningar.
export const GEO_EXTRA_KINDS = ["LAND_COVER", "BUILDINGS", "PARCELS"] as const;
export type GeoExtraKind = typeof GEO_EXTRA_KINDS[number];
const extraSchema = z.object({ kind: z.enum(GEO_EXTRA_KINDS), id: z.string().min(1).max(200), href: z.string().url().max(2000) }).strict();
export interface GeoExtraItem { readonly kind: GeoExtraKind; readonly id: string; readonly href: string }

export const geoJobCreateRequestSchema = z.object({
  formatVersion: z.literal(1),
  requestId: z.string().uuid(),
  kind: z.literal("PULLAUTIN"),
  engine: z.enum(GEO_JOB_ENGINES).optional(),
  name: z.string().trim().min(1).max(80),
  tiles: z.array(tileSchema).min(1).max(GEO_JOB_MAX_TILES).optional(),
  settings: settingsSchema.default({}),
  clip: clipSchema.optional(),
  /** Etappen (delområdet) som jobbet gäller: resultatet klipps mot dess gräns när det läses in (ägaren 2026-11-12). */
  areaId: z.string().uuid().optional(),
  extras: z.array(extraSchema).max(12).optional(),
  /**
   * Branternas trösklar när fallet mäts i markrastret (G4, ägaren 2026-11-11: «mer/mindre branter»): minsta fall för en brant
   * och för en opasserbar brant, i meter över ±3 m (förval 1,3 och 4,5). Ägaren 2026-11-12 («lägg in som val för kartritaren
   * hur det ska redovisas»): minsta längden för en opasserbar (förval 20 m; kartritare som ritar de flesta branter som
   * opasserbara har 10) och om passerbara branter ska föreslås med taggar.
   */
  cliffs: z.object({ minDrop: z.number().min(0.5).max(5), impassableDrop: z.number().min(1).max(10),
    impassableLength: z.number().min(5).max(60).optional(), tags: z.boolean().optional(),
    /** Ägaren 2026-11-22: Karttapullautins råa brantstreck (branter.dxf, stup.dxf) sparas bara när man kryssar i det. */
    rawTicks: z.boolean().optional() }).strict()
    .refine(value => value.impassableDrop > value.minDrop, "En opasserbar brant ska vara högre än en brant").optional(),
  /** «Kör om med andra inställningar»: rutorna, klipprutan och Lantmäteriets produkter tas från det jobbet (G6). */
  rerunOf: z.string().uuid().optional(),
  /** K5c del 2: fuktigheten ur laserns markmodell (kanaltröskeln i hektar, höjd över fuktstråket för blött och fuktigt). */
  moisture: z.object({ channelHa: z.number().min(0.25).max(10), wetMeters: z.number().min(0.1).max(3), moistMeters: z.number().min(0.2).max(5) })
    .strict().refine(value => value.moistMeters >= value.wetMeters, "Fuktigt ska vara minst lika högt som blött").optional(),
  /** K5c del 3: vegetationen ur laserns returer (Karttapullautins grönt, gult och undervegetation) som ytor; minsta yta i m². */
  vegetation: z.object({ minAreaM2: z.number().int().min(50).max(5000) }).strict().optional(),
  /**
   * PLAN.md M6 (ägaren 2026-11-22): «Spara även rå laserdata åt mig». Laserfilerna som körningen använde packas i en zip i
   * förrådet med en hämtningslänk som gäller i 7 dygn. Bara när förrådet är på (`GeoJobList.rawLaserAvailable`).
   */
  rawLaser: z.boolean().optional()
}).strict().refine(value => !!value.tiles !== !!value.rerunOf, "Rutorna eller jobbet att köra om, inte båda");

/**
 * Förvalen för en ny laserkörning: de som laserpanelen visar och som AI-kopplingens start_laser_job använder, så att en
 * körning som AI:n startar blir densamma som den en människa får utan att röra reglagen. Fuktigheten och vegetationen är
 * med (ägaren 2026-11-11), så att kärr och grönt alltid kommer med i grundkartan.
 */
// Ägaren 2026-11-15: fukten kalibrerad mot tre kartritare (fuktigt = 1,6 × blött, se map-project-laser-request.ts).
export const GEO_JOB_DEFAULTS = { contourInterval: 5, formline: 2, channelHa: 1, wetMeters: 0.25, minAreaM2: 300 } as const;

/** Förval: den nyaste skanningen för varje ruta (samma ruta kan finnas från flera år). */
export function newestLaserTiles<T extends { readonly id: string; readonly bbox: readonly number[] | null; readonly datetime: string | null }>(items: readonly T[]): T[] {
  const best = new Map<string, T>();
  for (const item of items) {
    const key = item.bbox ? item.bbox.map(value => value.toFixed(3)).join(",") : item.id;
    const prior = best.get(key);
    if (!prior || (item.datetime ?? "") > (prior.datetime ?? "")) best.set(key, item);
  }
  return [...best.values()];
}

export type GeoJobStatusView = "QUEUED" | "RUNNING" | "DONE" | "FAILED" | "CANCELLED";
export interface GeoJobView {
  readonly jobId: string; readonly name: string; readonly kind: "PULLAUTIN" | "DWG"; readonly status: GeoJobStatusView;
  /** Motor som körde eller ska köra laserjobbet (`otidgeo` eller `pullautin`); utelämnat för DWG. */
  readonly engine?: GeoJobEngine | undefined;
  readonly tiles: number; readonly settings: Readonly<Record<string, number>>;
  /** Laserdatan klipptes till den här rutan (SWEREF 99 TM, med marginal); null = hela rutorna bearbetades. */
  readonly clip: GeoClip | null;
  /** Etappen jobbet gäller, eller null för hela kartan. */
  readonly areaId: string | null;
  /** Den senaste laserskanningen bland rutorna (ÅÅÅÅ-MM-DD), när sökningen gav ett datum. */
  readonly scannedAt: string | null;
  /** Branternas trösklar (null = förvalet), fuktigheten och vegetationen som jobbet räknade, så att det kan köras om likadant. */
  readonly cliffs: { readonly minDrop: number; readonly impassableDrop: number; readonly impassableLength?: number | undefined; readonly tags?: boolean | undefined; readonly rawTicks?: boolean | undefined } | null;
  /** Vilka av Lantmäteriets vektorprodukter jobbet också läser (G8). */
  readonly extras: readonly GeoExtraKind[];
  readonly progress: { readonly step: string; readonly done: number; readonly total: number } | null;
  readonly error: string | null; readonly layerId: string | null;
  /** K5c del 2: fuktighetens underlag, när jobbet räknade fuktighet. */
  /** Steg som geo-arbetaren hoppade över (tidsgränsen eller ett fel i just det steget): ditches, stones, rock, knolls. */
  readonly skippedSteps: readonly string[];
  readonly moistureLayerId: string | null; readonly moisture: { readonly channelHa: number; readonly wetMeters: number; readonly moistMeters: number } | null;
  /** K5c del 3: vegetationen som ytor, när jobbet räknade den. */
  readonly vegetation: { readonly minAreaM2: number } | null;
  readonly outputs: readonly { readonly name: string; readonly mediaType: string; readonly byteSize: number }[];
  /** `accountId` är null när skaparens konto tagits bort (körningen finns kvar i det delade projektet). */
  readonly createdBy: { readonly accountId: string | null; readonly name: string | null }; readonly own: boolean;
  readonly createdAt: string; readonly finishedAt: string | null;
  /** När geo-arbetaren började köra jobbet (null innan start). */
  readonly startedAt?: string | null | undefined;
  /** Antalet försök geo-arbetaren gjort på jobbet. */
  readonly attempts?: number | undefined;
  /** Sammanfattning från geo-arbetaren när jobbet är klart (version, stegtider i ms, topp-RAM m.m.). */
  readonly summary?: Readonly<Record<string, number | string>> | null | undefined;
  /** Ägaren 2026-11-14: antalet etapper som geo-servern lagt ihop till den här körningen, eller som den håller på att lägga ihop. */
  readonly mergedStages?: number | undefined;
  /** PLAN.md M6: körningen bad om rå laserdata. */
  readonly rawLaserRequested?: boolean | undefined;
  /** PLAN.md M6: zip-filerna med rå laserdata (en per etapp i en delad körning) som ännu inte tagits bort. */
  readonly rawLaser?: readonly GeoRawLaserView[] | undefined;
}
/**
 * PLAN.md M6: en zip med rå laserdata i förrådet. `url` är en försignerad länk direkt till objektlagringen (bara för den som
 * lade körningen, och bara när filen är klar); den gäller till `expiresAt`, då filen också tas bort.
 */
export interface GeoRawLaserView {
  readonly status: "PENDING" | "READY" | "FAILED";
  readonly fileName: string; readonly byteSize: number | null; readonly expiresAt: string;
  readonly url: string | null; readonly error: string | null;
}
/**
 * Ägaren 2026-11-13 («om andra använder programmet kan geoservern bli full … hur många användare/kö det är»): läget på
 * geo-servern över alla kartprojekt, utan att säga vems jobben är. `ahead` är antalet jobb före i kön för projektets egna väntande.
 */
export interface GeoQueueView { readonly running: number; readonly waiting: number; readonly users: number; readonly ahead: Readonly<Record<string, number>> }
export interface GeoJobList { readonly formatVersion: 1; readonly jobs: readonly GeoJobView[]; readonly server: GeoServerView; readonly queue?: GeoQueueView;
  /** PLAN.md M6: om rutan «Spara även rå laserdata åt mig» går att välja (förrådet är på). */
  readonly rawLaserAvailable?: boolean | undefined;
  /** Ägaren 2026-11-30: O-Tids egen motor är spärrad på servern (`OTID_GEO_OTIDGEO=off`); körningarna går då med Karttapullautin. */
  readonly otidgeoBlocked?: boolean | undefined;
  /** ADR-0219 tillägg 2026-12-01: en tävling pågår; jobben väntar i kön till `until` (klockslaget `clock` i tävlingens tidszon). */
  readonly raceBlock?: GeoRaceBlockView | undefined }
/** Tävlingsspärren för laserkörningarna: när den slutar (ISO) och samma tid som HH:MM i tävlingens tidszon. */
export interface GeoRaceBlockView { readonly until: string; readonly clock: string }
/** Geo-serverns läge som det syns för användaren (K5b): igång, startar, saknas eller kan inte startas och varför. */
export interface GeoServerView { readonly state: "READY" | "STARTING" | "OFF" | "UNAVAILABLE" | "BUDGET" | "NOT_CONFIGURED"; readonly detail: string | null }

/** Geo-arbetarens anrop (bara med geo-arbetarens nyckel). */
export const geoWorkerProgressSchema = z.object({
  step: z.string().min(1).max(60), done: z.number().int().min(0).max(1000), total: z.number().int().min(0).max(1000)
}).strict();
export const geoWorkerFinishSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("DONE"), summary: z.record(z.string(), z.union([z.number(), z.string()])).optional() }).strict(),
  z.object({ status: z.literal("FAILED"), error: z.string().min(1).max(2000) }).strict()
]);
/**
 * Geo-arbetarens version (ägaren 2026-11-11: ett jobb kördes av en geo-server som fanns kvar med den gamla avbildningen). Arbetaren
 * skickar den i `x-otid-geo-version`; en äldre arbetare får inga jobb, och en server som O-Tid startat raderas. Höjs när
 * `scripts/geo-worker.ts` får något som jobben räknar med (samma tal står där; ett test håller dem lika).
 */
// 48 (2026-11-30): otidgeo med rena kurvor och formerna där det händer (`settings.profile`, `form_rise`).
export const GEO_WORKER_VERSION = 48;

/** PLAN.md M6: hur länge zip-filen med rå laserdata och dess länk finns (7 dygn, det längsta en försignerad länk får gälla). */
export const RAW_LASER_DAYS = 7;
/** Största zip med rå laserdata (en zip utan Zip64, och en enda uppladdning till objektlagringen). */
export const RAW_LASER_MAX_BYTES = 4 * 1024 ** 3 - 64 * 1024 ** 2;
/** Geo-arbetarens anrop om zip-filen: före uppladdningen (storleken), efter den, eller när den inte gick att göra. */
export const geoWorkerRawLaserSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("start"), byteLength: z.number().int().min(1).max(RAW_LASER_MAX_BYTES), files: z.number().int().min(1).max(100) }).strict(),
  z.object({ step: z.literal("done") }).strict(),
  z.object({ step: z.literal("failed"), error: z.string().min(1).max(500) }).strict()
]);

/**
 * Minnet (GB) som geo-servern behöver för ett jobb, efter områdets yta (ägaren 2026-11-12: «vill inte att det ska dö för
 * användarna»). Hela Djurgården (18 km²) och Nåttarö (20 km²) dog med 3,5 GB och går med 8 GB; utsnitt på 5 km² går med 4 GB.
 * Gränserna däremellan är satta med marginal, inte uppmätta. Samma regel står i scripts/geo-worker.ts (ett test håller dem lika).
 */
export function geoJobMemoryGb(request: { readonly clip?: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number } | null | undefined;
  readonly tiles?: readonly unknown[] | undefined }): number {
  const areaKm2 = request.clip ? Math.max(0, request.clip.maxX - request.clip.minX) * Math.max(0, request.clip.maxY - request.clip.minY) / 1e6
    : (request.tiles?.length ?? 0) * 6.25;
  return areaKm2 <= 8 ? 4 : areaKm2 <= 45 ? 8 : 16;
}

export const GEO_OUTPUT_NAME = /^[a-z0-9_.-]{1,60}$/;
/** K6b: DWG-ritningen som geo-arbetaren läser (indata, sparad som jobbets fil; resultatet heter ritning.geojson). */
export const GEO_DWG_INPUT = "indata.dwg";
export const GEO_DWG_MAX_BYTES = 75 * 1024 * 1024;
/** Största resultatfil (bilden kan bli stor när flera rutor slås ihop). */
// Ägaren 2026-11-11 («stup.dxf kunde inte skickas (500)» för sex laserrutor): kartinnehåll lagras i högst 101 delar om 1 MiB
// (map_content_part), så gränsen här är 100 MiB; den var 200 MiB och större filer gav ett serverfel i stället för ett besked.
export const GEO_OUTPUT_MAX_BYTES = 100 * 1024 * 1024;
