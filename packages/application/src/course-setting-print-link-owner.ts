import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { PrintLinkSavedProfile } from "@o-tid/contracts";
import { schema } from "@o-tid/database";
import type { Transaction } from "./course-setting";

/**
 * ADR-0231, tillägg: ägaren av tryckarens sparade profiler är arrangemangets klubb (arrangörsklubben i `race_organiser`, kopplad till
 * en klubb i O-Tid via `club_setting`) om det finns en, annars kontot som skapade länken. Nya länkar från samma ägare ser profilerna.
 */
export type ProfileOwner = { clubId: string; accountId?: undefined } | { accountId: string; clubId?: undefined };

export async function profileOwner(tx: Transaction, raceId: string, accountId: string): Promise<ProfileOwner> {
  const [club] = await tx.select({ clubId: schema.clubSettings.clubId }).from(schema.raceOrganisers)
    .innerJoin(schema.clubSettings, eq(schema.clubSettings.organisationId, schema.raceOrganisers.organisationId))
    .where(and(eq(schema.raceOrganisers.raceId, raceId), isNotNull(schema.clubSettings.organisationId)))
    .orderBy(asc(schema.clubSettings.clubId)).limit(1);
  return club ? { clubId: club.clubId } : { accountId };
}

const profiles = schema.printLinkProfiles;
export const ownedBy = (owner: ProfileOwner) => owner.clubId
  ? and(eq(profiles.clubId, owner.clubId), isNull(profiles.accountId)) : and(eq(profiles.accountId, owner.accountId!), isNull(profiles.clubId));

/** Ägarens profiler, senast ändrad först, med justeringarna och mottagaren på länken som skapade dem. */
export async function ownerProfiles(tx: Transaction, owner: ProfileOwner)
  : Promise<(PrintLinkSavedProfile & { via: string | null; data: Record<string, unknown> })[]> {
  const rows = await tx.select({ id: profiles.id, name: profiles.name, updatedAt: profiles.updatedAt, data: profiles.data,
    via: sql<string | null>`(select nullif(recipient, '') from course_setting_print_link l where l.id = ${profiles.createdViaLinkId})` })
    .from(profiles).where(ownedBy(owner)).orderBy(desc(profiles.updatedAt)).limit(200);
  return rows.map(row => ({ id: row.id, name: row.name, updatedAt: row.updatedAt.toISOString(), via: row.via, data: row.data }));
}
