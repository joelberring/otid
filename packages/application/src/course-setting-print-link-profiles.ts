import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  printLinkOpenedProfileSchema, printLinkSaveProfileRequestSchema, type PrintLinkColor, type PrintLinkOpenedProfile, type PrintLinkSavedProfile,
  type PrintLinkSymbol
} from "@o-tid/contracts";
import { isSavedPrinterColors, matchSavedPrinterColors, savedPrinterColors } from "@o-tid/course-setting";
import { schema, type Database } from "@o-tid/database";
import { courseSettingWrite, type Failure } from "./course-setting";
import { changesOf, storePrinterChanges, withLink, type PrintLinkFailure, type PrintLinkInput } from "./course-setting-print-link";
import { ownedBy, ownerProfiles, profileOwner } from "./course-setting-print-link-owner";
import type { RaceSessionProof } from "./race-session";

/**
 * ADR-0231, tillägg samma dag: tryckarens sparade profiler (som OCAD:s färgdialog: «Öppna profil…», «Spara», «Spara som…»).
 * Tryckaren sparar länkens ändringar (servern läser dem ur länken, inte ur anropet) under ett namn hos länkens ägare och öppnar en
 * profil på den här kartans färger och symboler (servern matchar och prövar som vid en vanlig ändring). Arrangören (ADMIN) ser och tar bort.
 */
const profiles = schema.printLinkProfiles;
const uuidPattern = /^[0-9a-f-]{36}$/;
const shown = (rows: Awaited<ReturnType<typeof ownerProfiles>>): PrintLinkSavedProfile[] => rows.map(({ id, name, updatedAt }) => ({ id, name, updatedAt }));

/** «Spara» (skriver över `overwrite`) eller «Spara som…» (nytt namn). Namnet är unikt hos ägaren ("name-taken"). */
export async function savePrintLinkSavedProfile(db: Database, input: PrintLinkInput & { request: unknown }, now = new Date())
  : Promise<PrintLinkFailure | { status: "invalid-request" } | { status: "not-found" } | { status: "name-taken" }
    | { status: "ok"; profiles: PrintLinkSavedProfile[]; saved: PrintLinkSavedProfile }> {
  const parsed = printLinkSaveProfileRequestSchema.safeParse(input.request);
  if (!parsed.success) return { status: "invalid-request" };
  const { name, overwrite } = parsed.data;
  return withLink(db, input, now, async (tx, link) => {
    const owner = await profileOwner(tx, link.raceId, link.createdBy);
    const data = savedPrinterColors(changesOf(link), link.colors as unknown as PrintLinkColor[]) as unknown as Record<string, unknown>;
    const [taken] = await tx.select({ id: profiles.id }).from(profiles).where(and(ownedBy(owner), sql`lower(${profiles.name}) = lower(${name})`));
    if (taken && taken.id !== overwrite) return { status: "name-taken" as const };
    let id: string;
    if (overwrite) {
      const updated = await tx.update(profiles).set({ name, data, updatedAt: now }).where(and(eq(profiles.id, overwrite), ownedBy(owner)))
        .returning({ id: profiles.id });
      if (updated.length === 0) return { status: "not-found" as const };
      id = overwrite;
    } else {
      id = randomUUID();
      await tx.insert(profiles).values({ id, clubId: owner.clubId ?? null, accountId: owner.accountId ?? null, name, data, createdViaLinkId: link.id,
        createdAt: now, updatedAt: now });
    }
    await tx.insert(schema.auditEvents).values({ raceId: link.raceId, entityType: "print_link_profile", entityId: id,
      action: overwrite ? "PRINT_LINK_PROFILE_UPDATED" : "PRINT_LINK_PROFILE_CREATED", actorKind: "COURSE_SETTING_PRINT_LINK", actorId: link.id,
      after: { name, colors: (data.colors as unknown[]).length }, createdAt: now });
    const list = shown(await ownerProfiles(tx, owner));
    return { status: "ok" as const, profiles: list, saved: list.find(row => row.id === id)! };
  });
}

/** «Öppna profil…»: profilens justeringar på den här kartans färger (nummer och namn, annars namn); färger som saknas redovisas. */
export async function openPrintLinkSavedProfile(db: Database, input: PrintLinkInput & { profileId: string }, now = new Date())
  : Promise<PrintLinkFailure | { status: "not-found" } | { status: "invalid-request" } | { status: "ok"; response: PrintLinkOpenedProfile }> {
  if (!uuidPattern.test(input.profileId)) return { status: "not-found" };
  return withLink(db, input, now, async (tx, link) => {
    const owner = await profileOwner(tx, link.raceId, link.createdBy);
    const [row] = await tx.select({ data: profiles.data, name: profiles.name }).from(profiles).where(and(eq(profiles.id, input.profileId), ownedBy(owner)));
    if (!row) return { status: "not-found" as const };
    if (!isSavedPrinterColors(row.data)) return { status: "invalid-request" as const };
    const { changes, skipped, skippedSymbols } = matchSavedPrinterColors(row.data, link.colors as unknown as PrintLinkColor[],
      link.symbols as unknown as PrintLinkSymbol[]);
    if (await storePrinterChanges(tx, link, changes, now, `profile:${input.profileId}`) !== "ok") return { status: "invalid-request" as const };
    return { status: "ok" as const, response: printLinkOpenedProfileSchema.parse({ formatVersion: 1, changes, skipped, skippedSymbols }) };
  });
}

/** Arrangören tar bort en sparad profil hos tävlingens ägare (ADMIN). */
export async function deletePrintLinkSavedProfileAsAdmin(db: Database, input: RaceSessionProof & { profileId: string }, now = new Date())
  : Promise<Failure | { status: "ok" }> {
  if (!uuidPattern.test(input.profileId)) return { status: "not-found" };
  return courseSettingWrite(db, input, now, "ADMIN", async (tx, raceId, actorId) => {
    const [link] = await tx.select({ createdBy: schema.courseSettingPrintLinks.createdBy }).from(schema.courseSettingPrintLinks)
      .where(and(eq(schema.courseSettingPrintLinks.raceId, raceId), sql`${schema.courseSettingPrintLinks.revokedAt} is null`)).limit(1);
    const owner = await profileOwner(tx, raceId, link?.createdBy ?? actorId);
    const removed = await tx.delete(profiles).where(and(eq(profiles.id, input.profileId), ownedBy(owner))).returning({ name: profiles.name });
    if (removed.length === 0) return { status: "not-found" as const };
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "print_link_profile", entityId: input.profileId, action: "PRINT_LINK_PROFILE_DELETED",
      actorKind: "USER_ACCOUNT", actorId, after: { name: removed[0]!.name }, createdAt: now });
    return { status: "ok" as const };
  });
}
