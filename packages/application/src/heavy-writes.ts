import { HEAVY_WRITE_OBJECTS } from "@o-tid/contracts";
import { diskBrakeState } from "./disk-brake";
import { accountMapQuotaBytes, mapStorageQuota, mapStorageUsage } from "./map-content";
import { mapProjectQuotaAccount } from "./map-project-bytes";
import type { DbExecutor } from "./snapshot";
import type { Database } from "@o-tid/database";
import type { ClubFailure, ClubProof } from "./club-access";
import { requireMapProject } from "./map-project-access";
import { sql } from "drizzle-orm";

/**
 * ADR-0232: det TUNGA som skriver mycket – nya kartprojekt, grundkarta och laserkörningar, import till kartprojekt,
 * kartuppladdningar (tävlingskarta, träningsgruppens bibliotek, klubbarkivet, kartbanken), stora förslag och sparade PDF:er och
 * bilder – prövas här, efter behörigheten och före skrivningen:
 *
 * 1. Nödbromsen på disken (`disk-brake.ts`): på = nekas för alla.
 * 2. Kontots kvot (`OTID_MAP_QUOTA_ACCOUNT_MB` eller superadmins gräns för kontot): kartfilerna och kartprojekten tillsammans
 *    (`mapStorageUsage`). Ett kartprojekts tillägg räknas mot projektets ägarkonto (`mapProjectQuotaAccount`), annars mot kontot
 *    som gör det.
 *
 * Vanliga ändringar i synken, allt som rör tävlingar (anmälan, avläsning, resultat, live, utskrift) och inloggning prövas aldrig.
 * Nekandet är ett undantag (`HeavyWriteRefused`) som rullar tillbaka transaktionen; webbens anropshanterare gör det till 507 med
 * ett vänligt besked och MCP till ett verktygsfel.
 */
type Env = Partial<Record<string, string | undefined>>;

/** Ett förslag med fler ändringar än så räknas som tungt (en import eller ett stort AI-förslag; synkens omgång är högst 200). */
export const HEAVY_PROPOSAL_EDITS = HEAVY_WRITE_OBJECTS;

export type HeavyWriteRefusal =
  | { readonly reason: "DISK"; readonly usedPercent: number | null; readonly limitPercent: number }
  | { readonly reason: "QUOTA"; readonly usedBytes: number; readonly limitBytes: number; readonly mapProjectBytes: number };

export class HeavyWriteRefused extends Error {
  constructor(readonly refusal: HeavyWriteRefusal) {
    super(heavyWriteText(refusal, "sv"));
    this.name = "HeavyWriteRefused";
  }
}

export interface HeavyWriteInput {
  /** Kontot som gör det (null = ingen kvot att pröva, bara bromsen). */
  readonly accountId: string | null;
  /** Kartprojektet det gäller: då prövas projektets ägarkontos kvot. */
  readonly projectId?: string | undefined;
  /** Bara bromsen (t.ex. när innehållet räknas mot en klubbs gräns i stället för kontots). */
  readonly diskOnly?: boolean;
  /**
   * Tävlingens karta (ägaren 2026-12-06): en tävling som går inom `RACE_MAP_GRACE_DAYS` dygn (eller gick i går) får alltid ladda
   * upp sin karta, så att ingen arrangör står utan karta inför tävlingen. Då prövas varken bromsen eller kvoten här.
   */
  readonly raceId?: string | undefined;
  readonly env?: Env;
  readonly now?: Date;
}

/** Vad som stoppar ett tungt tillägg just nu, eller null. */
export async function heavyWriteProblem(tx: DbExecutor, input: HeavyWriteInput): Promise<HeavyWriteRefusal | null> {
  const env = input.env ?? process.env;
  if (input.raceId && await raceIsSoon(tx, input.raceId, input.now ?? new Date())) return null;
  const brake = await diskBrakeState({ env, now: input.now });
  if (brake.engaged && brake.limitPercent !== null) return { reason: "DISK", usedPercent: brake.usedPercent, limitPercent: brake.limitPercent };
  if (input.diskOnly) return null;
  const account = input.projectId ? await mapProjectQuotaAccount(tx, input.projectId) ?? input.accountId : input.accountId;
  if (!account) return null;
  const limit = await accountMapQuotaBytes(tx, account, mapStorageQuota(env));
  if (limit === null) return null;
  const usage = await mapStorageUsage(tx, account);
  return usage.accountBytes >= limit ? { reason: "QUOTA", usedBytes: usage.accountBytes, limitBytes: limit, mapProjectBytes: usage.mapProjectBytes } : null;
}

/** Dygn framåt då en tävlings karta alltid får laddas upp. */
export const RACE_MAP_GRACE_DAYS = 14;

/** Går tävlingen från i går till och med `RACE_MAP_GRACE_DAYS` dygn framåt? */
async function raceIsSoon(tx: DbExecutor, raceId: string, now: Date): Promise<boolean> {
  const day = (offset: number) => new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const [row] = (await tx.execute<{ soon: boolean }>(sql`select exists (select 1 from race where id = ${raceId}::uuid
    and race_date between ${day(-1)}::date and ${day(RACE_MAP_GRACE_DAYS)}::date) as soon`)).rows;
  return row?.soon === true;
}

/** Kastar `HeavyWriteRefused` när det tunga inte får göras. */
export async function assertHeavyWrite(tx: DbExecutor, input: HeavyWriteInput): Promise<void> {
  const refusal = await heavyWriteProblem(tx, input);
  if (refusal) throw new HeavyWriteRefused(refusal);
}

const MB = 1024 * 1024;
const mb = (bytes: number) => String(Math.ceil(bytes / MB));

/** Beskedet (MCP-verktygen och loggen; webben har samma texter i i18n). */
export function heavyWriteText(refusal: HeavyWriteRefusal, language: "sv" | "en"): string {
  if (refusal.reason === "DISK") {
    return language === "en"
      ? "The server is almost full right now, so new maps and large imports are paused. What you already have works as usual."
      : "Servern är nästan full just nu, så nya kartor och stora importer är pausade. Det du redan har fungerar som vanligt.";
  }
  return language === "en"
    ? `Your storage is full: ${mb(refusal.usedBytes)} of ${mb(refusal.limitBytes)} MB used (map projects ${mb(refusal.mapProjectBytes)} MB). ` +
      "New maps and large imports are paused until you remove something or a superadmin raises your limit. Drawing in your maps works as usual."
    : `Ditt lagringsutrymme är fullt: ${mb(refusal.usedBytes)} av ${mb(refusal.limitBytes)} MB används (kartprojekt ${mb(refusal.mapProjectBytes)} MB). ` +
      "Nya kartor och stora importer är pausade tills du tagit bort något eller superadmin höjt din gräns. Att rita i dina kartor fungerar som vanligt.";
}

/**
 * Frågan före en stor inläggning i webbens kartläge (grundkartan och importen läggs i kartan och skickas sedan med synken, som
 * aldrig nekas): den som får rita i projektet får veta om det är pausat. Ger null när det får göras.
 */
export async function checkMapProjectHeavyWrite(db: Database, input: ClubProof & { projectId: string }, now = new Date(), env: Env = process.env)
  : Promise<ClubFailure | { status: "ok"; refusal: HeavyWriteRefusal | null }> {
  return db.transaction(async tx => {
    const access = await requireMapProject(tx, input, now, "propose", false);
    if (access.status !== "ok") return access;
    return { status: "ok", refusal: await heavyWriteProblem(tx, { accountId: access.accountId, projectId: access.project.id, env, now }) } as const;
  });
}
