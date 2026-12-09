import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  unknownReadoutDismissalRequestSchema, unknownReadoutDismissalResponseSchema, type UnknownReadoutDismissalResponse
} from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { lockRaceForMutation } from "./concurrency";
import { readoutsWithResults } from "./readout-lookup";
import type { DbExecutor } from "./snapshot";

/**
 * Ägaren efter Stockholm by Night 2026-12-09: «jag har okända brickor som folk har provanmält. dessa ska inte koppla till
 * några löpare men det går inte att godkänna resultatet om dessa ligger kvar». En okänd avläsning avfärdas («Inte en
 * löpare»), en eller flera på en gång, med vem och när och en auditpost per avläsning. Avfärdade visas inte bland okända
 * brickor, räknas inte vid fastställandet och kopplas inte till den som senare får brickan. «Ångra» tar tillbaka
 * avfärdandet. Avläsningen ändras aldrig. Bara administratören (funktionären direktanmäler, ADR-0172 beslut 3).
 */

type Input = RaceSessionProof & { request: unknown };
export type UnknownReadoutDismissalResult =
  | { status: "unauthorized" | "forbidden" | "invalid-request" | "conflict" }
  | { status: "saved"; response: UnknownReadoutDismissalResponse };

/** Gällande avfärdanden per avläsning: när och av vem (kontots namn, om det finns). */
export async function activeDismissals(tx: DbExecutor, raceId: string, readoutIds?: readonly string[]) {
  if (readoutIds?.length === 0) return new Map<string, { at: Date; byName: string | null }>();
  const rows = await tx.select({ readoutId: schema.unknownReadoutDismissals.readoutId, at: schema.unknownReadoutDismissals.dismissedAt,
    name: schema.userAccounts.displayName }).from(schema.unknownReadoutDismissals)
    .leftJoin(schema.userAccounts, eq(schema.userAccounts.id, schema.unknownReadoutDismissals.dismissedByAccountId))
    .where(and(eq(schema.unknownReadoutDismissals.raceId, raceId), isNull(schema.unknownReadoutDismissals.undoneAt),
      ...(readoutIds ? [inArray(schema.unknownReadoutDismissals.readoutId, [...readoutIds])] : [])));
  return new Map(rows.map(row => [row.readoutId, { at: row.at, byName: row.name?.trim() ? row.name.trim().slice(0, 200) : null }]));
}

export async function dismissUnknownReadoutsAsAdmin(db: Database, input: Input, now = new Date()): Promise<UnknownReadoutDismissalResult> {
  const parsed = unknownReadoutDismissalRequestSchema.safeParse(input.request);
  if (!parsed.success) return { status: "invalid-request" };
  const request = parsed.data;
  const response = (raceId: string, replayed: boolean, savedAt: Date) => ({ status: "saved" as const,
    response: unknownReadoutDismissalResponseSchema.parse({ formatVersion: 1, replayed, requestId: request.requestId, raceId,
      action: request.action, readoutIds: request.readoutIds, savedAt: savedAt.toISOString() }) });
  return db.transaction(async (tx) => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN", requireCsrf: true }, now, "update");
    if (auth.status !== "authenticated") return auth;
    const { raceId, accountId } = auth.principal;
    await lockRaceForMutation(tx, raceId);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${request.requestId}, 0))`);
    // Samma begäran igen ger samma kvitto (auditposterna bär begärans id).
    const earlier = await tx.select({ action: schema.auditEvents.action, entityId: schema.auditEvents.entityId,
      actorId: schema.auditEvents.actorId, createdAt: schema.auditEvents.createdAt }).from(schema.auditEvents)
      .where(and(eq(schema.auditEvents.raceId, raceId), eq(schema.auditEvents.requestId, request.requestId)));
    if (earlier.length > 0) {
      const action = request.action === "DISMISS" ? "UNKNOWN_READOUT_DISMISSED" : "UNKNOWN_READOUT_DISMISSAL_UNDONE";
      const ids = new Set(earlier.map(row => row.entityId));
      if (earlier.some(row => row.action !== action || row.actorId !== accountId) || ids.size !== request.readoutIds.length ||
        request.readoutIds.some(id => !ids.has(id))) return { status: "conflict" };
      return response(raceId, true, earlier[0]!.createdAt);
    }
    const readouts = await tx.select({ id: schema.cardReadouts.id, cardNumber: schema.cardReadouts.cardNumber,
      status: sql<string | null>`${schema.deviceIngestOutcomes.serverResult}->>'status'` }).from(schema.cardReadouts)
      .innerJoin(schema.deviceIngestOutcomes, eq(schema.deviceIngestOutcomes.rawMessageId, schema.cardReadouts.rawMessageId))
      .where(and(eq(schema.cardReadouts.raceId, raceId), inArray(schema.cardReadouts.id, request.readoutIds)));
    if (readouts.length !== request.readoutIds.length || readouts.some(row => row.status !== "UNKNOWN_CARD")) return { status: "conflict" };
    const active = await activeDismissals(tx, raceId, request.readoutIds);
    if (request.action === "DISMISS") {
      // Bara olösta: en kopplad avläsning (eller en som redan gett ett resultat) och en redan avfärdad avfärdas inte.
      const resolved = await tx.select({ id: schema.unknownReadoutResolutions.readoutId }).from(schema.unknownReadoutResolutions)
        .where(inArray(schema.unknownReadoutResolutions.readoutId, request.readoutIds));
      if (resolved.length > 0 || active.size > 0 || (await readoutsWithResults(tx, request.readoutIds)).size > 0) return { status: "conflict" };
      await tx.insert(schema.unknownReadoutDismissals).values(readouts.map(row => ({ id: randomUUID(), raceId, readoutId: row.id,
        cardNumber: row.cardNumber, dismissedAt: now, dismissedByAccountId: accountId })));
    } else {
      if (active.size !== request.readoutIds.length) return { status: "conflict" };
      await tx.update(schema.unknownReadoutDismissals).set({ undoneAt: now, undoneByAccountId: accountId })
        .where(and(eq(schema.unknownReadoutDismissals.raceId, raceId), isNull(schema.unknownReadoutDismissals.undoneAt),
          inArray(schema.unknownReadoutDismissals.readoutId, request.readoutIds)));
    }
    await tx.insert(schema.auditEvents).values(readouts.map(row => ({ raceId, entityType: "card_readout", entityId: row.id,
      action: request.action === "DISMISS" ? "UNKNOWN_READOUT_DISMISSED" : "UNKNOWN_READOUT_DISMISSAL_UNDONE",
      actorKind: "USER_ACCOUNT" as const, actorId: accountId, requestId: request.requestId,
      after: { cardNumber: row.cardNumber, dismissed: request.action === "DISMISS" }, createdAt: now })));
    return response(raceId, false, now);
  });
}
