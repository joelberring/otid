import { z } from "zod";

/**
 * Ägaren 2026-11-08: klubbens enhetsregister (migration 0102). En enhet känns igen på serienumret; utläsningen eller
 * inställningen på sidan Läs ut enheter sparar det senaste. Ledare och administratörer sparar och skriver anteckningar,
 * administratörer tar bort, alla medlemmar ser listan.
 */
const serial = z.number().int().min(1).max(4_294_967_295);
const small = (max: number) => z.number().int().min(0).max(max).nullable();

export const clubDeviceRecordSchema = z.object({
  formatVersion: z.literal(1),
  serialNumber: serial,
  model: z.string().trim().max(40).nullable(),
  firmware: z.string().trim().max(20).nullable(),
  code: small(511),
  mode: small(255),
  batteryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  batteryCapacityRaw: small(65_535),
  memoryKb: small(255),
  backupCount: small(1_000_000),
  /** Enhetens klocka minus datorns, ms (positivt = före). */
  clockOffsetMs: z.number().int().min(-2_000_000_000).max(2_000_000_000).nullable(),
  /** Ägaren 2026-12-05 (migration 0157): aktiv tid i minuter (0x7E–0x7F); utan fältet sparas null (äldre klient). */
  activeMinutes: small(65_535).optional(),
  /** Ägaren 2026-12-06 (migration 0159): batteriets förbrukning i mAs (0x34–0x37); utan fältet sparas null (äldre klient). */
  batteryUsedRaw: small(4_294_967_295).optional()
}).strict();
export type ClubDeviceRecord = z.infer<typeof clubDeviceRecordSchema>;

/**
 * Ägaren 2026-12-05 (migration 0157): enhetens status, satt av en ledare. I bruk är förval; Trasig eller ska bytas räknas som
 * «behöver åtgärd» i listan.
 */
export const CLUB_DEVICE_STATUSES = ["IN_USE", "SPARE", "BROKEN"] as const;
export type ClubDeviceStatus = (typeof CLUB_DEVICE_STATUSES)[number];

/** PUT: anteckningen, statusen eller båda (minst en). */
export const clubDeviceNoteSchema = z.object({ formatVersion: z.literal(1), serialNumber: serial, note: z.string().trim().max(500).optional(),
  status: z.enum(CLUB_DEVICE_STATUSES).optional() }).strict().refine(value => value.note !== undefined || value.status !== undefined);
export const clubDeviceDeleteSchema = z.object({ formatVersion: z.literal(1), serialNumber: serial }).strict();

export interface ClubDeviceView {
  readonly serialNumber: number; readonly model: string | null; readonly firmware: string | null; readonly code: number | null; readonly mode: number | null;
  readonly batteryDate: string | null; readonly batteryCapacityRaw: number | null; readonly memoryKb: number | null; readonly backupCount: number | null;
  readonly clockOffsetMs: number | null; readonly note: string; readonly firstSeenAt: string; readonly lastReadAt: string;
  readonly lastReadBy: string | null;
  /** Migration 0157; `lastReadAt`/`lastReadBy` är senast kontrollerad (utläst eller inställd). */
  readonly status: ClubDeviceStatus;
  /** Aktiv tid i minuter vid senaste kontrollen, eller null. AIR+ syns i `mode` (0x12–0x15). */
  readonly activeMinutes: number | null;
  /** Migration 0159: batteriets förbrukning i mAs vid senaste kontrollen, eller null. */
  readonly batteryUsedRaw: number | null;
}
export interface ClubDeviceList {
  readonly formatVersion: 1; readonly devices: readonly ClubDeviceView[]; readonly canRecord: boolean; readonly canDelete: boolean;
  /** Ägaren 2026-12-05: klubbens namn (sidan Kontrollera enheter) och serverns klocka när listan lästes (varning om datorns klocka går fel). */
  readonly clubName: string; readonly serverTime: string;
}
