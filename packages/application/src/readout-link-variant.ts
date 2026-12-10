import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { schema } from "@o-tid/database";
import {
  courseVariantForReadout, linkVariantChange, variantFromPunches, withProposedEntryVariants, type LinkVariantChange, type NormalizedCardReadout, type RaceSnapshot
} from "@o-tid/domain";
import { latestResultReadAt } from "./readout-lookup";
import type { DbExecutor } from "./snapshot";

/**
 * Varianten när en okänd bricka kopplas till en löpare i en gafflad klass: avläsningen bedöms mot varianten som
 * stämplingarna passar, och den sparas på löparen (ADR-0169 beslut 2, användartestet 2026-11-12). Ger ögonblicksbilden
 * med den sparade varianten och, när löparen hade en annan tilldelad variant, bytet (`change`) så att det kan visas.
 * Utan gafflad bana eller när varianten redan är den rätta ändras inget.
 */
export async function useFittingVariant(tx: DbExecutor, snapshot: RaceSnapshot, readout: NormalizedCardReadout, entryId: string):
  Promise<{ snapshot: RaceSnapshot; change?: LinkVariantChange }> {
  const current = snapshot.entries.find((entry) => entry.id === entryId)?.courseVariantCode;
  const detected = courseVariantForReadout(readout, withProposedEntryVariants(snapshot, new Map([[entryId, null]])));
  if (!detected || detected.code === current) return { snapshot };
  const change = linkVariantChange(readout, snapshot, entryId);
  await tx.update(schema.entries).set({ courseVariantCode: detected.code }).where(eq(schema.entries.id, entryId));
  return { snapshot: withProposedEntryVariants(snapshot, new Map([[entryId, detected.code]])), ...(change ? { change } : {}) };
}

/** Orsaken i historiken när servern sätter varianten ur stämplingarna (ägaren 2026-12-10). */
export const VARIANT_FROM_PUNCHES_REASON = "Variant vald ur stämplingarna";

/**
 * Gafflad löpare utan variant (ägaren 2026-12-10, efter Stockholm by Night): passar stämplingarna exakt en variant utan fel
 * sparas den på löparen innan resultatet sparas, så att resultatrevisionen bygger på varianten och «Resultaten är klara»
 * går igenom. Bedömningen ändras inte (samma variant väljs med och utan den sparad, `variantFromPunches`), så en enhet som
 * bedömt lokalt utan variant får samma utfall som servern. Ingen ny paketversion här: avläsningen håller ett delat lås på
 * tävlingen, och enheterna får varianten med nästa paket. Passar ingen eller flera varianter ändras inget (fastställandet
 * visar då «saknar variant»). Ger ögonblicksbilden med varianten.
 */
export async function assignVariantFromPunches(tx: DbExecutor, snapshot: RaceSnapshot, readout: NormalizedCardReadout,
  entryId: string, source: { raceId: string; cause: string; actorAccountId: string | null; requestId: string | null;
    now?: Date }): Promise<RaceSnapshot> {
  const code = variantFromPunches(readout, snapshot, entryId);
  if (!code) return snapshot;
  const before = snapshot.entries.find((entry) => entry.id === entryId)?.courseVariantCode ?? null;
  await tx.update(schema.entries).set({ courseVariantCode: code }).where(eq(schema.entries.id, entryId));
  await tx.insert(schema.auditEvents).values({ raceId: source.raceId, entityType: "entry", entityId: entryId,
    action: "ENTRY_COURSE_VARIANT_FROM_PUNCHES", actorKind: source.actorAccountId ? "USER_ACCOUNT" : null,
    actorId: source.actorAccountId, requestId: source.requestId, before: { courseVariantCode: before },
    after: { courseVariantCode: code, reason: VARIANT_FROM_PUNCHES_REASON, readoutId: readout.id, cause: source.cause },
    ...(source.now ? { createdAt: source.now } : {}) });
  return withProposedEntryVariants(snapshot, new Map([[entryId, code]]));
}

/**
 * Brickan fick sin löpare genom avläsningsvyn (direktanmälan, CREATED, eller koppling till en anmäld, LINKED), och löparen
 * har ännu inget resultat från en avläsning: avläsningen som nu kommer är den som anmälan gällde. Utan nät skickas anmälan
 * före avläsningen, och då ska varianten väljas och sparas här precis som när avläsningen kom först (`linkUnresolvedReadout`).
 */
export async function registeredAtReadout(tx: DbExecutor, raceId: string, entryId: string, cardNumber: string):
  Promise<"CREATED" | "LINKED" | undefined> {
  const [row] = await tx.select({ outcome: schema.readoutRegistrations.outcome }).from(schema.readoutRegistrations)
    .where(and(eq(schema.readoutRegistrations.raceId, raceId), eq(schema.readoutRegistrations.entryId, entryId),
      eq(schema.readoutRegistrations.cardNumber, cardNumber), inArray(schema.readoutRegistrations.outcome, ["CREATED", "LINKED"])))
    .orderBy(desc(schema.readoutRegistrations.createdAt)).limit(1);
  if (!row || await latestResultReadAt(tx, entryId) !== null) return undefined;
  return row.outcome === "CREATED" ? "CREATED" : "LINKED";
}

/** Löparens senaste bricka före `cardNumber` (en släppt koppling), för historiken "bricka före → efter". */
export async function previousCardOf(tx: DbExecutor, raceId: string, entryId: string, cardNumber: string): Promise<string | null> {
  const [row] = await tx.select({ cardNumber: schema.cardAssignments.cardNumber }).from(schema.cardAssignments)
    .where(and(eq(schema.cardAssignments.raceId, raceId), eq(schema.cardAssignments.entryId, entryId),
      ne(schema.cardAssignments.cardNumber, cardNumber), eq(schema.cardAssignments.active, false)))
    .orderBy(desc(schema.cardAssignments.createdAt), desc(schema.cardAssignments.id)).limit(1);
  return row?.cardNumber ?? null;
}
