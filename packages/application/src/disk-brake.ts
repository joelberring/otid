import { stat, statfs } from "node:fs/promises";

/**
 * ADR-0232 beslut 1: nödbromsen på disken. När serverns disk är fylld till gränsen (`OTID_DISK_BRAKE_PERCENT`, förval 85) nekas
 * det tunga som skriver mycket (nya kartprojekt, grundkarta, import, kartuppladdningar, stora AI-förslag, sparade PDF:er och
 * bilder; `heavy-writes.ts`). Bromsen släpper först när disken är `DISK_BRAKE_HYSTERESIS` procentenheter under gränsen, så att
 * den inte slår av och på kring gränsen. Disken mäts som serverbevakningen gör (samma sökväg och samma räkning som `df`) och
 * högst en gång per minut per process; läget hålls i processen (varje instans mäter samma disk).
 */
type Env = Partial<Record<string, string | undefined>>;

export const DEFAULT_DISK_BRAKE_PERCENT = 85;
/** Bromsen släpper så här många procentenheter under gränsen. */
export const DISK_BRAKE_HYSTERESIS = 2;
/** Disken mäts högst så här ofta. */
export const DISK_BRAKE_MEASURE_MS = 60_000;

export interface DiskBrakeSettings {
  /** Null = bromsen är avstängd (`0` eller `off`). */
  readonly limitPercent: number | null;
  readonly releasePercent: number | null;
}

/** `OTID_DISK_BRAKE_PERCENT`: heltal 1–100, `0` eller `off` stänger av; ett ogiltigt värde ger förvalet (och en rad i loggen vid start). */
export function diskBrakeSettings(env: Env = process.env): DiskBrakeSettings {
  const raw = env.OTID_DISK_BRAKE_PERCENT?.trim().toLowerCase();
  if (raw === "off" || raw === "0") return { limitPercent: null, releasePercent: null };
  const parsed = raw && /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  const limit = parsed >= 1 && parsed <= 100 ? parsed : DEFAULT_DISK_BRAKE_PERCENT;
  return { limitPercent: limit, releasePercent: Math.max(0, limit - DISK_BRAKE_HYSTERESIS) };
}

export function diskBrakeSettingsProblems(env: Env): string[] {
  const raw = env.OTID_DISK_BRAKE_PERCENT?.trim().toLowerCase();
  if (!raw || raw === "off" || /^\d+$/.test(raw) && Number(raw) <= 100) return [];
  return ["OTID_DISK_BRAKE_PERCENT ska vara ett heltal 1–100 (0 eller off = av); förvalet 85 används"];
}

/**
 * Gränslogiken med hysteres: av → på när disken når gränsen; på → av först under släppgränsen. En misslyckad mätning (null)
 * behåller läget. Avstängd broms är alltid av.
 */
export function nextDiskBrake(engaged: boolean, usedPercent: number | null, settings: DiskBrakeSettings): boolean {
  if (settings.limitPercent === null || settings.releasePercent === null) return false;
  if (usedPercent === null) return engaged;
  return engaged ? usedPercent >= settings.releasePercent : usedPercent >= settings.limitPercent;
}

/**
 * Disken som df räknar: storleken är använt + tillgängligt (utan filsystemets reserv för root), så att procenten blir samma som
 * hälsokontrollens `df` (OTID_DISK_ALERT_PERCENT).
 */
export async function readDisk(path: string): Promise<{ totalBytes: number; freeBytes: number } | null> {
  try {
    const info = await statfs(path);
    const used = (info.blocks - info.bfree) * info.bsize;
    const free = info.bavail * info.bsize;
    return { totalBytes: used + free, freeBytes: free };
  } catch { return null; }
}

/**
 * Disken som serverbevakningen mäter (`readHost`): katalogen med säkerhetskopiorna när den syns (i `web`). Publikens instanser
 * ser den inte; där mäts mellanlagret (`/cache`, samma katalog på värden som `./backups`) och annars roten.
 */
export async function watchedDiskPath(env: Env = process.env): Promise<string> {
  const exists = (path: string) => stat(path).then(() => true, () => false);
  const backupDir = env.OTID_BACKUP_DIR?.trim() || "/backups";
  if (await exists(backupDir)) return backupDir;
  const cacheDir = env.OTID_CACHE_DIR?.trim();
  return cacheDir && await exists(cacheDir) ? cacheDir : "/";
}

export const diskUsedPercent = (disk: { totalBytes: number; freeBytes: number }) =>
  disk.totalBytes > 0 ? (disk.totalBytes - disk.freeBytes) / disk.totalBytes * 100 : 0;

export interface DiskBrakeState {
  readonly engaged: boolean;
  /** Diskens fyllnadsgrad vid senaste mätningen; null när den inte gick att mäta. */
  readonly usedPercent: number | null;
  readonly limitPercent: number | null;
  readonly releasePercent: number | null;
  readonly measuredAt: Date | null;
  /** När bromsen slog till (null när den är av). */
  readonly since: Date | null;
}

type Measure = () => Promise<number | null>;
interface Cache { state: DiskBrakeState; pending: Promise<DiskBrakeState> | null }
const globalBrake = globalThis as typeof globalThis & { oTidDiskBrake?: Cache };

const OFF: DiskBrakeState = { engaged: false, usedPercent: null, limitPercent: null, releasePercent: null, measuredAt: null, since: null };

async function measureWatchedDisk(env: Env): Promise<number | null> {
  const disk = await readDisk(await watchedDiskPath(env));
  return disk ? diskUsedPercent(disk) : null;
}

/**
 * Bromsens läge just nu. Mäter disken om den senaste mätningen är äldre än en minut (eller `force`), annars det cachade läget;
 * samtidiga anrop delar en mätning. `measure` byts ut i tester.
 */
export async function diskBrakeState(options: { env?: Env | undefined; now?: Date | undefined; measure?: Measure | undefined; force?: boolean | undefined } = {}): Promise<DiskBrakeState> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const settings = diskBrakeSettings(env);
  const cache = globalBrake.oTidDiskBrake ??= { state: OFF, pending: null };
  if (settings.limitPercent === null) return { ...OFF, usedPercent: cache.state.usedPercent, measuredAt: cache.state.measuredAt };
  const fresh = cache.state.measuredAt && now.getTime() - cache.state.measuredAt.getTime() < DISK_BRAKE_MEASURE_MS
    && cache.state.limitPercent === settings.limitPercent;
  if (fresh && !options.force) return cache.state;
  cache.pending ??= (async () => {
    try {
      const used = await (options.measure ?? (() => measureWatchedDisk(env)))();
      const before = cache.state.engaged;
      const engaged = nextDiskBrake(before, used, settings);
      cache.state = { engaged, usedPercent: used ?? cache.state.usedPercent, limitPercent: settings.limitPercent,
        releasePercent: settings.releasePercent, measuredAt: now,
        since: engaged ? cache.state.since ?? now : null };
      if (engaged !== before) {
        console.warn(engaged
          ? `Nödbromsen på disken slog till: ${used?.toFixed(1)} % (gräns ${settings.limitPercent} %). Tunga skrivningar nekas (ADR-0232).`
          : `Nödbromsen på disken släppte: ${used?.toFixed(1)} % (släpper under ${settings.releasePercent} %).`);
      }
      return cache.state;
    } finally { cache.pending = null; }
  })();
  return cache.pending;
}

/** Glömmer läget (tester och när gränsen ändras). */
export function resetDiskBrake(): void {
  globalBrake.oTidDiskBrake = { state: OFF, pending: null };
}
