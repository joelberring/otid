import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import { schema, type Database } from "@o-tid/database";
import { evaluateReadoutForEntry, rankClassesByCourseFit, type RaceSnapshot } from "@o-tid/domain";
import type { EntryTransferPlan } from "@o-tid/contracts";
import { classVariantCodes, variantAfterClassChange } from "./course-variants";
import { latestResultReadout, readoutClaims, recalculationReadout } from "./card-reuse";
import { directEntryStartTime } from "./start-draw-basis";
import { normalizedReadout } from "./result-revisions";
import { assessReadOutEntries } from "./result-reassessment";

/**
 * Klassbyte i ett steg (ägaren efter Stockholm by Night 2026-12-09: «det var många steg så de som skötte programmet förstod
 * inte», «man måste skriva in starttid manuellt», «struligt … om man inte visste vilken karta denne sprang»). Det som går att
 * härleda härleds på servern, likadant i förhandsvisningen och när bytet sparas:
 * - Starttiden följer nya klassens startsätt: stämplad start → ingen fast tid (startstämplingen gäller); fast start med
 *   klassens gemensamma tid (masstart i lottningen, eller alla andra i klassen har samma tid) → klassens tid; annars
 *   (minutstart) behålls löparens tilldelade tid, och saknas den gäller startstämplingen. En inskriven tid går före allt.
 * - Varianten i en gafflad klass väljs ur stämplingarna (varianten som passar). Passar ingen variant blir löparen utan
 *   variant och bedöms mot den som passar bäst (felstämplad); varianten kan sedan väljas för hand.
 * - Ett avläst resultat räknas om direkt på den nya banan (`CLASS_CHANGE_RECALCULATION`).
 */
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type EntryRow = typeof schema.entries.$inferSelect;
type Readout = typeof schema.cardReadouts.$inferSelect;
export type TargetClass = { id: string; name: string; startRule: "FIXED" | "PUNCH"; courseVersionId: string };

export type TransferDerivation = {
  fixedStartTime: Date | null;
  start: EntryTransferPlan["start"]["source"];
  courseVariantCode: string | null;
  variant: EntryTransferPlan["variant"]["fit"];
  readout: Readout | undefined;
};

/** Klassens gemensamma starttid: masstart i lottningen, annars samma tid för alla (minst två) andra i klassen. */
async function classStartTime(tx: Transaction, raceId: string, classId: string, entryId: string): Promise<Date | null> {
  const mass = await directEntryStartTime(tx, raceId, classId);
  if (mass) return mass;
  const rows = await tx.select({ time: schema.entries.fixedStartTime }).from(schema.entries)
    .where(and(eq(schema.entries.raceId, raceId), eq(schema.entries.classId, classId), ne(schema.entries.id, entryId),
      isNull(schema.entries.struckAt), isNull(schema.entries.teamId))).limit(10_001);
  const times = new Set(rows.map(row => row.time?.getTime() ?? null));
  if (rows.length < 2 || times.size !== 1 || times.has(null)) return null;
  return rows[0]!.time;
}

/** Avläsningen som löparens resultat bygger på, annars brickans senaste avläsning som ingen annan har (som omräkningen). */
async function entryReadout(tx: Transaction, raceId: string, entryId: string): Promise<Readout | undefined> {
  const own = await latestResultReadout(tx, entryId);
  const assignments = await tx.select({ cardNumber: schema.cardAssignments.cardNumber }).from(schema.cardAssignments)
    .where(and(eq(schema.cardAssignments.raceId, raceId), eq(schema.cardAssignments.entryId, entryId),
      eq(schema.cardAssignments.active, true))).orderBy(asc(schema.cardAssignments.id)).limit(2);
  const card = assignments.length === 1 ? assignments[0]!.cardNumber : undefined;
  const [byCard] = card === undefined ? [] : await tx.select().from(schema.cardReadouts)
    .where(and(eq(schema.cardReadouts.raceId, raceId), eq(schema.cardReadouts.cardNumber, card)))
    .orderBy(desc(schema.cardReadouts.readAt), desc(schema.cardReadouts.id)).limit(1);
  return recalculationReadout(entryId, own, card, byCard, await readoutClaims(tx, raceId, byCard ? [byCard.id] : []));
}

/** Starttid och variant efter bytet. `enteredStartTime` = tid som arrangören skrivit in (bara vid fast start). */
export async function deriveTransfer(tx: Transaction, raceId: string, entry: EntryRow, target: TargetClass,
  enteredStartTime: string | null, snapshot: RaceSnapshot): Promise<TransferDerivation> {
  let fixedStartTime: Date | null = null;
  let start: TransferDerivation["start"] = "START_PUNCH";
  if (target.startRule === "FIXED") {
    const classTime = enteredStartTime === null ? await classStartTime(tx, raceId, target.id, entry.id) : null;
    if (enteredStartTime !== null) { fixedStartTime = new Date(enteredStartTime); start = "ENTERED"; }
    else if (classTime) { fixedStartTime = classTime; start = "CLASS_START"; }
    else if (entry.fixedStartTime) { fixedStartTime = entry.fixedStartTime; start = "KEPT"; }
  }
  const readout = await entryReadout(tx, raceId, entry.id);
  const codes = await classVariantCodes(tx, raceId, target.id);
  if (codes.length === 0) return { fixedStartTime, start, courseVariantCode: null, variant: "NOT_FORKED", readout };
  if (!readout) {
    return { fixedStartTime, start, readout, variant: "NO_READOUT",
      courseVariantCode: await variantAfterClassChange(tx, raceId, entry.id, target.id, entry.courseVariantCode) };
  }
  const [fit] = rankClassesByCourseFit(readout.punches, snapshot, new Set([target.id]));
  return fit?.ok && fit.variantCode
    ? { fixedStartTime, start, readout, variant: "FITS", courseVariantCode: fit.variantCode }
    : { fixedStartTime, start, readout, variant: "NO_FIT", courseVariantCode: null };
}

/** Ögonblicksbilden som om bytet vore gjort (förhandsvisningen). */
export function proposedSnapshot(snapshot: RaceSnapshot, entryId: string, target: TargetClass, derived: TransferDerivation): RaceSnapshot {
  return { ...snapshot, entries: snapshot.entries.map(row => {
    if (row.id !== entryId) return row;
    const rest = { ...row };
    delete (rest as { fixedStartTime?: string }).fixedStartTime;
    delete (rest as { courseVariantCode?: string }).courseVariantCode;
    return { ...rest, classId: target.id,
      ...(derived.fixedStartTime ? { fixedStartTime: derived.fixedStartTime.toISOString() } : {}),
      ...(derived.courseVariantCode ? { courseVariantCode: derived.courseVariantCode } : {}) };
  }) };
}

/** Beskedet: starttid, variant och resultatet före och efter (bara när löparen har ett avläst resultat som räknas om). */
export async function transferPlan(tx: Transaction, raceId: string, entry: EntryRow, currentClass: { id: string; name: string },
  derived: TransferDerivation, before: RaceSnapshot, after: RaceSnapshot): Promise<EntryTransferPlan> {
  const assessed = await assessReadOutEntries(tx, raceId, [currentClass], before, after, [entry.id]);
  if (assessed === "too-large") throw new Error("Klassen har för många deltagare för omräkning");
  const row = assessed.find(item => item.entryId === entry.id && item.recalculate);
  const outcome = row ? evaluateReadoutForEntry(normalizedReadout(row.readout), after, entry.id) : undefined;
  const elapsed = (value: unknown) => typeof value === "number" ? { elapsedMs: value } : {};
  return {
    start: { source: derived.start, fixedStartTime: derived.fixedStartTime?.toISOString() ?? null },
    variant: { fit: derived.variant, code: derived.courseVariantCode },
    result: row && outcome ? {
      before: { status: row.before, ...elapsed(row.latest?.evaluation && (row.latest.evaluation as { elapsedMs?: unknown }).elapsedMs) },
      after: { status: outcome.status, reason: outcome.reason, ...elapsed("elapsedMs" in outcome ? outcome.elapsedMs : undefined) },
      manualDecision: row.manualDecision === true
    } : null
  };
}
