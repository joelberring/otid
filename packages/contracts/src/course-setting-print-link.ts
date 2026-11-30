import { z } from "zod";
import { uuidSchema as uuid, sha256HexSchema } from "./ids";
import { printJobKindSchema, printJobStatusSchema } from "./course-setting-print";

/**
 * ADR-0231: tryckarens länk (tryckläget, steg 1). Arrangören skickar en ögonblicksbild av klara tryckjobb; den som trycker
 * öppnar `/tryck#<nyckel>` utan konto, skriver koden (sex siffror), ändrar bara färgerna (CMYK och ljushet per kartfärg och
 * banans färg) och skapar egna PDF:er av ögonblicksbilden. Nyckeln och koden visas en gång, när länken skapas.
 */
const instant = z.iso.datetime();
/** Nyckeln: 32 byte i base64url utan utfyllnad. */
export const printLinkTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const printLinkCodeSchema = z.string().regex(/^\d{6}$/);
const percent = z.number().finite().min(0).max(100);
const cmyk100Schema = z.object({ c: percent, m: percent, y: percent, k: percent }).strict();
const ocadId = z.number().int().min(-1_000_000).max(1_000_000);

/** En kartfärg i tabellen: OCAD-id, namn och färgen i kartfilen (procent), i OCAD:s ordning (överst först). */
export const printLinkColorSchema = z.object({ ocadId, name: z.string().max(200), cmyk: cmyk100Schema }).strict();
export type PrintLinkColor = z.infer<typeof printLinkColorSchema>;
export const PRINT_LINK_MAX_ITEMS = 10;

/** En utskrift som tryckaren kan skapa PDF av (arrangörens klara tryckjobb). */
export const printLinkItemSchema = z.object({ id: uuid, label: z.string().max(500), kind: printJobKindSchema,
  /** Utskriftens skala (1:n) om alla kartor i den har samma, annars null; kartans skala står i vyn. */
  printScale: z.number().positive().nullable().optional() }).strict();
export type PrintLinkItem = z.infer<typeof printLinkItemSchema>;

/** Tryckarens PDF (jobbet i kön). */
export const printLinkJobSchema = z.object({
  id: uuid, label: z.string().max(500), status: printJobStatusSchema, createdAt: instant, finishedAt: instant.nullable(),
  pages: z.number().int().nonnegative().nullable(), byteLength: z.number().int().nonnegative().nullable(), error: z.string().max(2000).nullable()
}).strict();
export type PrintLinkJob = z.infer<typeof printLinkJobSchema>;

const mm = z.number().finite().min(0).max(1000);
const symbolField = z.enum(["lineWidth", "hatchWidth", "hatchSpacing", "structureWidth", "structureHeight", "structureLineWidth", "borderWidth"]);
/** En symbols ändrade mått (mm, `PrintSymbolOverride`); gränserna prövas av `printSymbolOverridesAllowed` i servern. */
const symbolOverrideSchema = z.object({ code: z.string().min(1).max(32), name: z.string().max(200), lineWidth: mm.optional(), hatchWidth: mm.optional(),
  hatchSpacing: mm.optional(), structureWidth: mm.optional(), structureHeight: mm.optional(), structureLineWidth: mm.optional(), borderWidth: mm.optional() })
  .strict();
/** En symbol i kartan (`PrintableSymbol`): nummer, namn, typ, färger, antal och måtten i filen. */
export const printLinkSymbolSchema = z.object({
  code: z.string().min(1).max(32), name: z.string().max(200), kind: z.enum(["POINT", "LINE", "AREA", "TEXT"]),
  colors: z.array(z.object({ id: z.number().int(), name: z.string().max(200) }).strict()).max(50), count: z.number().int().nonnegative(),
  dimensions: z.object({ kind: z.enum(["POINT", "LINE", "AREA", "TEXT"]), lineWidth: mm.optional(), hatchWidth: mm.optional(), hatchSpacing: mm.optional(),
    hatchAngles: z.array(z.number().finite()).max(20).optional(), structureWidth: mm.optional(), structureHeight: mm.optional(),
    structureLineWidth: mm.optional(), structureAngle: z.number().finite().optional(), structureShifted: z.boolean().optional(), borderWidth: mm.optional(),
    editable: z.array(symbolField).max(7) }).strict()
}).strict();
export type PrintLinkSymbol = z.infer<typeof printLinkSymbolSchema>;

/**
 * Tryckarens ändringar: banans färg (null = arrangörens), kartfärgerna (CMYK som den ska tryckas och ljushet −100…100) och
 * symbolernas mått.
 */
export const printerChangesSchema = z.object({
  course: cmyk100Schema.nullable(),
  colors: z.array(z.object({ ocadId, cmyk: cmyk100Schema, lighten: z.number().finite().min(-100).max(100) }).strict()).max(500),
  symbols: z.array(symbolOverrideSchema).max(300).optional()
}).strict();

/** ADR-0231, tillägg: en sparad tryckprofil (ägaren är arrangemangets klubb eller kontot som skapade länken). */
export const printLinkSavedProfileSchema = z.object({ id: uuid, name: z.string().max(80), updatedAt: instant }).strict();
export type PrintLinkSavedProfile = z.infer<typeof printLinkSavedProfileSchema>;
const savedName = z.string().trim().min(1).max(80);

// --- Arrangören ---

export const printLinkCreateRequestSchema = z.object({
  formatVersion: z.literal(1),
  /** Arrangörens klara tryckjobb som ska med (samma profil). */
  jobIds: z.array(uuid).min(1).max(PRINT_LINK_MAX_ITEMS),
  /** Mottagarens namn eller e-post, bara som etikett. */
  recipient: z.string().trim().max(200),
  /** Länken gäller till och med den dagen i tävlingens tidszon. */
  lastDay: z.iso.date(),
  colors: z.array(printLinkColorSchema).max(500),
  /** Kartans symboler som används (Workerns `printableSymbols`). */
  symbols: z.array(printLinkSymbolSchema).max(2000).optional()
}).strict();

export const printLinkInfoSchema = z.object({
  status: z.enum(["ACTIVE", "EXPIRED", "LOCKED"]), createdAt: instant, expiresAt: instant, recipient: z.string().max(200),
  lastOpenedAt: instant.nullable(), items: z.array(printLinkItemSchema).max(PRINT_LINK_MAX_ITEMS),
  /** Hur många kartfärger tryckaren ändrat och om banans färg ändrats; när han senast sparade. */
  changedColors: z.number().int().nonnegative(), courseChanged: z.boolean(), profileUpdatedAt: instant.nullable(),
  jobs: z.array(printLinkJobSchema).max(50),
  /** Tryckarens profil (null = inga ändringar), för «Ladda ner tryckarens färger» och import under Avancerat. */
  profile: z.record(z.string(), z.unknown()).nullable()
}).strict();

export const printLinkStateSchema = z.object({
  formatVersion: z.literal(1), raceId: uuid, raceDate: z.iso.date(), today: z.iso.date(),
  /** Den senaste länken som inte är avstängd (gäller, har gått ut eller är låst), annars null. */
  link: printLinkInfoSchema.nullable(),
  /** Sparade tryckprofiler hos ägaren, med justeringarna (`SavedPrinterColors`) och länkens mottagare. */
  profiles: z.array(printLinkSavedProfileSchema.extend({ via: z.string().max(200).nullable(), data: z.record(z.string(), z.unknown()) }).strict()).max(200)
}).strict();
export type PrintLinkState = z.infer<typeof printLinkStateSchema>;

/** Svaret när länken skapats: läget, nyckeln och koden (den enda gången de lämnas ut). */
export const printLinkCreatedSchema = printLinkStateSchema.extend({ token: printLinkTokenSchema, code: printLinkCodeSchema }).strict();
export type PrintLinkCreated = z.infer<typeof printLinkCreatedSchema>;

// --- Tryckaren ---

export const printLinkViewSchema = z.object({
  formatVersion: z.literal(1), raceName: z.string().max(400), expiresAt: instant,
  items: z.array(printLinkItemSchema).max(PRINT_LINK_MAX_ITEMS),
  colors: z.array(printLinkColorSchema).max(500),
  symbols: z.array(printLinkSymbolSchema).max(2000),
  /** Kartans skala (1:n) ur banläggningen, för symbolmåtten «på papperet»; null = okänd. */
  mapScale: z.number().positive().nullable(),
  /** Arrangörens profil (före tryckarens ändringar), för färgerna «Före». */
  baseProfile: z.record(z.string(), z.unknown()),
  changes: printerChangesSchema, profileUpdatedAt: instant.nullable(),
  /** Kartfilen för förhandsvisningen (null = ingen karta eller nedladdningsspärrad). */
  map: z.object({ sha256: sha256HexSchema }).strict().nullable(),
  jobs: z.array(printLinkJobSchema).max(50),
  /** Sparade tryckprofiler hos länkens ägare. */
  profiles: z.array(printLinkSavedProfileSchema).max(200)
}).strict();
export type PrintLinkView = z.infer<typeof printLinkViewSchema>;

export const printLinkProfileRequestSchema = printerChangesSchema.extend({ formatVersion: z.literal(1) }).strict();
export const printLinkJobRequestSchema = z.object({ formatVersion: z.literal(1), requestId: uuid, item: uuid }).strict();
/** «Spara» (`overwrite` = den öppnade profilen) eller «Spara som…» (`overwrite` null); färgerna tas ur länken, inte ur anropet. */
export const printLinkSaveProfileRequestSchema = z.object({ formatVersion: z.literal(1), name: savedName, overwrite: uuid.nullable() }).strict();
export const printLinkProfilesSchema = z.object({ formatVersion: z.literal(1), profiles: z.array(printLinkSavedProfileSchema).max(200),
  saved: printLinkSavedProfileSchema.optional() }).strict();
/** «Öppna profil…»: ändringarna på den här kartan och namnen på färgerna som inte finns i den. */
export const printLinkOpenedProfileSchema = z.object({ formatVersion: z.literal(1), changes: printerChangesSchema, skipped: z.array(z.string().max(200)).max(500),
  skippedSymbols: z.array(z.string().max(240)).max(300) }).strict();
export type PrintLinkOpenedProfile = z.infer<typeof printLinkOpenedProfileSchema>;

export const printLinkJobsSchema = z.object({ formatVersion: z.literal(1), jobs: z.array(printLinkJobSchema).max(50) }).strict();

/** Felet: ogiltig, avstängd, utgången, låst och okänd länk ger alltid LINK_INVALID; fel kod CODE_INVALID. */
export const printLinkErrorResponseSchema = z.object({
  formatVersion: z.literal(1),
  error: z.enum(["LINK_INVALID", "CODE_INVALID", "NOT_FOUND", "INVALID_REQUEST", "FORBIDDEN", "RATE_LIMITED", "BUSY", "NAME_TAKEN",
    "INTERNAL_ERROR"])
}).strict();
export type PrintLinkErrorCode = z.infer<typeof printLinkErrorResponseSchema>["error"];
