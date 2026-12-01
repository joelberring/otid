import { z } from "zod";
import { UUID_SOURCE as canonicalUuidPattern } from "./ids";

/**
 * Superadmin: laserkörningarna (ägaren 2026-12-01: «se vilka som gör kartor när geo-servern går igång»). Bara läsning:
 * vilka som har körningar igång, varje kontos månad och de senaste körningarna med konto, kartprojekt och tider.
 */
const uuid = z.string().regex(new RegExp(`^${canonicalUuidPattern}$`));
const time = z.iso.datetime({ offset: true });
const count = z.number().int().min(0);

export const SUPERADMIN_GEO_JOB_STATUSES = ["QUEUED", "RUNNING", "DONE", "FAILED", "CANCELLED"] as const;

export const superadminGeoJobSchema = z.object({
  jobId: uuid,
  /** Null när kontot har tagits bort (körningen finns kvar i projektet). */
  accountId: uuid.nullable(),
  email: z.string().max(320).nullable(),
  displayName: z.string().max(200).nullable(),
  projectId: uuid,
  projectName: z.string().max(200),
  /** Körningens namn som användaren gav den (med «etapp n av m» för en delad körning). */
  name: z.string().max(200).nullable(),
  kind: z.enum(["PULLAUTIN", "DWG"]),
  status: z.enum(SUPERADMIN_GEO_JOB_STATUSES),
  tiles: count,
  worker: z.string().max(200).nullable(),
  error: z.string().max(300).nullable(),
  createdAt: time,
  startedAt: time.nullable(),
  finishedAt: time.nullable()
}).strict();

export const superadminGeoAccountMonthSchema = z.object({
  accountId: uuid.nullable(),
  email: z.string().max(320).nullable(),
  displayName: z.string().max(200).nullable(),
  jobs: count,
  failed: count,
  /** Laserrutor som räknas mot kontots månadsgräns (samma regel som kvoten). */
  tiles: count,
  /** Summan av körtiderna (start till slut, eller till nu för en pågående), i minuter. */
  minutes: count,
  lastAt: time
}).strict();

export const superadminGeoServerSchema = z.object({
  name: z.string().max(200),
  serverType: z.string().max(100),
  status: z.enum(["STARTING", "READY"]),
  createdAt: time,
  lastJobAt: time.nullable()
}).strict();

export const superadminGeoJobsSchema = z.object({
  /** Körningar som pågår eller väntar, äldst först. */
  active: z.array(superadminGeoJobSchema).max(200),
  /** Den här månaden (UTC) per konto, flest rutor först. */
  month: z.array(superadminGeoAccountMonthSchema).max(500),
  /** De senaste körningarna, nyast först. */
  recent: z.array(superadminGeoJobSchema).max(200),
  /** Geo-servrar som finns just nu (inte raderade). */
  servers: z.array(superadminGeoServerSchema).max(50),
  /** ADR-0219 tillägg 2026-12-01: tävlingsspärren, när en tävling pågår (inga jobb lämnas ut, ingen ny geo-server startas). */
  raceBlock: z.object({ until: time, clock: z.string().regex(/^\d{2}:\d{2}$/) }).strict().optional(),
  generatedAt: time
}).strict();

export type SuperadminGeoJob = z.infer<typeof superadminGeoJobSchema>;
export type SuperadminGeoJobs = z.infer<typeof superadminGeoJobsSchema>;
