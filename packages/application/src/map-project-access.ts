import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { MapProjectRole, SourceDownloadPolicy } from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { clubJournal, clubMembership, clubRoleAtLeast, type ClubFailure, type ClubProof } from "./club-access";
import { UUID_PATTERN } from "./serialization";
import type { DbExecutor } from "./snapshot";
import { authenticateUserAccountSessionForMutation, authenticateUserAccountSessionForProtectedRead } from "./user-account";

/**
 * ADR-0219 beslut 2–3: behörigheten i kartprojekten finns bara här.
 * - Ägare (`OWNER`) hanterar medlemmar, byter namn, avslutar och öppnar igen, byter arbetssätt, hanterar delområden och avgör
 *   förslag; Ändra (`EDIT`) ändrar kartan (direkt eller som förslag, `editRoute` i map-revision); Föreslå (`SUGGEST`, K1) ritar
 *   bara förslag; Läsa (`READ`) ser kartan, ändringarna, förslagen och vem som gjort dem.
 * - Ett projekt ägs av sina medlemmar; klubben är valfri (rättelsen 2026-11-07). Hör projektet till en klubb har klubbens
 *   administratörer och ägare samma rätt som projektets ägare, så att det aldrig blir utan någon som kan hantera det. Ett eget
 *   projekt kan inte bli utan ägare: den sista ägaren kan inte lämna och inte ta bort sitt konto medan andra är med
 *   (`soleOwnerships`); är ägaren ensam tas projektet bort med kontot.
 * - En som inte är medlem får "not-found" (projektets existens röjs inte).
 * Inbjudningar till projektet tas när projektet öppnas, som för klubbar och grupper.
 */
export type MapProjectTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type MapProjectRow = typeof schema.mapProjects.$inferSelect;
export type MapProjectNeed = "view" | "propose" | "edit" | "manage";
export type MapProjectLock = "none" | "share" | "update";

const RANK: Record<MapProjectRole, number> = { READ: 0, SUGGEST: 1, EDIT: 2, OWNER: 3 };
export const mapProjectRoleAtLeast = (role: MapProjectRole, minimum: MapProjectRole) => RANK[role] >= RANK[minimum];
const higher = (a: MapProjectRole | undefined, b: MapProjectRole | undefined) => !a ? b : !b ? a : RANK[a] >= RANK[b] ? a : b;

const invitations = schema.mapProjectInvitations;
const open = and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt));

/** Projektets öppna inbjudningar (listan Medlemmar). */
export async function openMapProjectInvitations(tx: DbExecutor, projectId: string) {
  return tx.select({ id: invitations.id, email: invitations.email, role: invitations.role, createdAt: invitations.createdAt })
    .from(invitations).where(and(eq(invitations.projectId, projectId), open)).orderBy(asc(invitations.createdAt), asc(invitations.id)).limit(2000);
}

/**
 * Gör kontots öppna inbjudningar till medlemskap (alla, eller bara projektet `projectId`). Kräver bekräftad e-post och ett konto
 * som inte är spärrat. En högre roll ersätter en lägre, aldrig tvärtom. Ger antalet.
 */
export async function acceptMapProjectInvitations(tx: DbExecutor, accountId: string, now: Date, projectId?: string): Promise<number> {
  const [account] = await tx.select({ email: schema.userAccounts.email, verifiedAt: schema.userAccounts.emailVerifiedAt,
    blockedAt: schema.userAccounts.blockedAt }).from(schema.userAccounts).where(eq(schema.userAccounts.id, accountId));
  if (!account || !account.verifiedAt || account.blockedAt) return 0;
  const pending = await tx.select({ id: invitations.id }).from(invitations)
    .where(and(eq(invitations.email, account.email), open, projectId ? eq(invitations.projectId, projectId) : undefined))
    .orderBy(asc(invitations.createdAt)).limit(200);
  let accepted = 0;
  for (const { id } of pending) {
    const [invitation] = await tx.update(invitations).set({ acceptedAt: now, acceptedAccountId: accountId })
      .where(and(eq(invitations.id, id), open)).returning();
    if (!invitation) continue;
    const members = schema.mapProjectMembers;
    const [member] = await tx.select({ role: members.role }).from(members)
      .where(and(eq(members.projectId, invitation.projectId), eq(members.accountId, accountId)));
    if (!member) {
      await tx.insert(members).values({ projectId: invitation.projectId, accountId, role: invitation.role, addedBy: invitation.actorAccountId,
        addedAt: now });
    } else if (higher(member.role, invitation.role) !== member.role) {
      await tx.update(members).set({ role: invitation.role }).where(and(eq(members.projectId, invitation.projectId), eq(members.accountId, accountId)));
    }
    accepted += 1;
  }
  return accepted;
}

async function mapProjectMembershipOf(tx: DbExecutor, accountId: string, project: Pick<MapProjectRow, "id" | "clubId">)
  : Promise<{ role: MapProjectRole; memberLastSeenAt: Date | null | undefined } | undefined> {
  const [row] = await tx.select({
    role: schema.mapProjectMembers.role,
    addedBy: schema.mapProjectMembers.addedBy,
    lastSeenAt: schema.mapProjectMembers.lastSeenAt
  }).from(schema.mapProjectMembers)
    .where(and(eq(schema.mapProjectMembers.projectId, project.id), eq(schema.mapProjectMembers.accountId, accountId)));
  // ADR-0186, granskningen 3.7: en roll som någon annan gett kontot gäller först med bekräftad e-postadress (som i klubbar,
  // grupper och banläggningen). Den som skapat projektet själv behåller sin roll.
  let member = row;
  if (row && row.addedBy !== accountId) {
    const [account] = await tx.select({ verifiedAt: schema.userAccounts.emailVerifiedAt }).from(schema.userAccounts).where(eq(schema.userAccounts.id, accountId));
    if (!account?.verifiedAt) member = undefined;
  }
  const club = project.clubId ? await clubMembership(tx, { accountId, clubId: project.clubId }, "none") : undefined;
  const role = higher(member?.role, club && clubRoleAtLeast(club.role, "ADMIN") ? "OWNER" : undefined);
  return role ? { role, memberLastSeenAt: row ? row.lastSeenAt : undefined } : undefined;
}

/** Kontots roll i projektet: medlemskapet, eller ägare för administratörer och ägare i projektets klubb. Undefined = ingen. */
export async function mapProjectRoleOf(tx: DbExecutor, accountId: string, project: Pick<MapProjectRow, "id" | "clubId">)
  : Promise<MapProjectRole | undefined> {
  return (await mapProjectMembershipOf(tx, accountId, project))?.role;
}

/** Får kontot lägga projektets resultat i klubbarkivet (projektet hör till en klubb och kontot är administratör där)? */
export async function mapProjectCanArchive(tx: DbExecutor, accountId: string, project: Pick<MapProjectRow, "clubId">): Promise<boolean> {
  if (!project.clubId) return false;
  const club = await clubMembership(tx, { accountId, clubId: project.clubId }, "none");
  return !!club && clubRoleAtLeast(club.role, "ADMIN");
}

/** Etapp 2: sant när projektets grundkarta i klubbarkivet har nedladdningsspärr (`CUSTODIANS_ONLY`). */
export async function mapProjectArchiveLocked(tx: DbExecutor, project: Pick<MapProjectRow, "baseVersionId">): Promise<boolean> {
  if (!project.baseVersionId) return false;
  const [row] = await tx.select({ policy: schema.clubMaps.sourceDownloadPolicy })
    .from(schema.clubMapVersions)
    .innerJoin(schema.clubMaps, eq(schema.clubMaps.id, schema.clubMapVersions.mapId))
    .where(eq(schema.clubMapVersions.id, project.baseVersionId));
  return row?.policy === "CUSTODIANS_ONLY";
}

/** Etapp 2: effektiv nedladdningspolicy för ett kartprojekt (egen policy kombinerad med ev. klubbarkivspärr). */
export function mapProjectEffectiveDownloadPolicy(
  project: Pick<MapProjectRow, "sourceDownloadPolicy">,
  archiveLocked: boolean
): SourceDownloadPolicy {
  return archiveLocked || project.sourceDownloadPolicy === "CUSTODIANS_ONLY" ? "CUSTODIANS_ONLY" : "ALLOWED";
}

/**
 * Etapp 2: får kontot ladda ner projektets råa källfil (`/source`), resultatfiler (`/outputs/:id`), aktuell fil
 * (`/current-file`) eller Mapper-export (`/export?format=omap`)?
 * - Spärrad grundkarta i klubbarkivet: endast klubbens administratörer/ägare.
 * - Projektets egen policy `CUSTODIANS_ONLY`: endast projektets ägare (inkl. klubbens administratörer/ägare).
 * - Annars (`ALLOWED`): alla medlemmar i projektet.
 */
export async function mapProjectCanDownloadSource(
  tx: DbExecutor,
  accountId: string,
  role: MapProjectRole,
  project: Pick<MapProjectRow, "clubId" | "baseVersionId" | "sourceDownloadPolicy">,
  archiveLocked?: boolean
): Promise<boolean> {
  const lockedByArchive = archiveLocked ?? await mapProjectArchiveLocked(tx, project);
  if (lockedByArchive) return mapProjectCanArchive(tx, accountId, project);
  if (project.sourceDownloadPolicy === "CUSTODIANS_ONLY") return role === "OWNER";
  return true;
}

/** Vad rollen får i projektet (Föreslå och Ändra bara när projektet är öppet). */
export function mapProjectAllows(role: MapProjectRole, project: Pick<MapProjectRow, "status">, need: MapProjectNeed): boolean {
  if (need === "view") return true;
  if (need === "propose") return project.status === "OPEN" && mapProjectRoleAtLeast(role, "SUGGEST");
  if (need === "edit") return project.status === "OPEN" && mapProjectRoleAtLeast(role, "EDIT");
  return role === "OWNER";
}

/**
 * Etapp 3B: får kontot skapa en ny kartversion i projektet? Matchar serverns faktiska kontroll i `writeMapProjectVersion`:
 * kräver projektägare (`manage`) OCH att servern kan skriva grundfilens format (`.omap` alltid; `.ocd` när `OTID_OCAD_WRITE=1`).
 */
export function mapProjectCanWriteVersion(
  role: MapProjectRole,
  project: Pick<MapProjectRow, "status" | "baseFormat">,
  ocadWrite: boolean
): boolean {
  return mapProjectAllows(role, project, "manage") && (project.baseFormat === "OMAP" || ocadWrite);
}

/** Inloggad medlem med projektet (låst enligt `lock`, förval FOR UPDATE när `write`), eller felet. */
export async function requireMapProject(tx: MapProjectTransaction, proof: ClubProof & { projectId: string }, now: Date, need: MapProjectNeed,
  write: boolean, lock: MapProjectLock = write ? "update" : "none")
  : Promise<ClubFailure | { status: "ok"; accountId: string; role: MapProjectRole; project: MapProjectRow; memberLastSeenAt: Date | null | undefined }> {
  if (!UUID_PATTERN.test(proof.projectId)) return { status: "not-found" };
  const auth = write ? await authenticateUserAccountSessionForMutation(tx, { ...proof, requireCsrf: true }, now)
    : await authenticateUserAccountSessionForProtectedRead(tx, proof, now);
  if (auth.status !== "authenticated") return auth;
  return requireMapProjectForAccount(tx, auth.principal.accountId, proof.projectId, now, need, write, lock);
}

/**
 * Samma prövning för ett konto som redan är känt (K2: AI-kopplingens nyckel i stället för sessionen). Projektet låses enligt
 * `lock` (förval FOR UPDATE när `write`).
 */
export async function requireMapProjectForAccount(tx: MapProjectTransaction, accountId: string, projectId: string, now: Date, need: MapProjectNeed,
  write: boolean, lock: MapProjectLock = write ? "update" : "none")
  : Promise<ClubFailure | { status: "ok"; accountId: string; role: MapProjectRole; project: MapProjectRow; memberLastSeenAt: Date | null | undefined }> {
  if (!UUID_PATTERN.test(projectId)) return { status: "not-found" };
  const query = tx.select().from(schema.mapProjects).where(eq(schema.mapProjects.id, projectId));
  const [project] = lock === "update" ? await query.for("update") : lock === "share" ? await query.for("share") : await query;
  if (!project) return { status: "not-found" };
  let membership = await mapProjectMembershipOf(tx, accountId, project);
  if (!membership && await acceptMapProjectInvitations(tx, accountId, now, project.id) > 0) {
    membership = await mapProjectMembershipOf(tx, accountId, project);
  }
  if (!membership) return { status: "not-found" };
  if (!mapProjectAllows(membership.role, project, need)) return { status: "forbidden" };
  await touchMapProject(tx, project, now);
  return { status: "ok", accountId, role: membership.role, project, memberLastSeenAt: membership.memberLastSeenAt };
}

/** Hur ofta `last_opened_at` skrivs som tätast. */
const TOUCH_INTERVAL_MS = 60 * 60_000;
/** ADR-0233: hur ofta `last_used_at` (när projektet får sova) skrivs som tätast. */
const USED_INTERVAL_MS = 10 * 60_000;

/**
 * PLAN.md steg L4 (ADR-0224 beslut 5): noterar att projektet används. All åtkomst med behörighet går genom
 * `requireMapProjectForAccount` (webben, AI-kopplingen, export), så tidpunkten sätts här. Den skrivs högst en gång i timmen
 * (med snabb JS-förkoll på `project.lastOpenedAt` innan UPDATE) och bara om raden inte är låst av någon annan (`skip locked`),
 * så att en läsning aldrig väntar på en pågående ändring.
 */
async function touchMapProject(tx: MapProjectTransaction, project: Pick<MapProjectRow, "id" | "lastOpenedAt" | "lastUsedAt">, now: Date): Promise<void> {
  const staleMs = now.getTime() - TOUCH_INTERVAL_MS, usedStaleMs = now.getTime() - USED_INTERVAL_MS;
  if (project.lastOpenedAt !== null && project.lastOpenedAt.getTime() >= staleMs
    && project.lastUsedAt !== null && project.lastUsedAt.getTime() >= usedStaleMs) return;
  const stale = new Date(staleMs).toISOString(), usedStale = new Date(usedStaleMs).toISOString(), at = now.toISOString();
  // ADR-0233: `last_used_at` (högst var 10:e minut) avgör när projektet får sova.
  await tx.execute(sql`update map_project set last_used_at = ${at}::timestamptz,
    last_opened_at = case when last_opened_at is null or last_opened_at < ${stale}::timestamptz then ${at}::timestamptz else last_opened_at end
    where id in (select id from map_project where id = ${project.id}::uuid and (last_opened_at is null or last_opened_at < ${stale}::timestamptz
      or last_used_at is null or last_used_at < ${usedStale}::timestamptz) for update skip locked)`);
}

/** Projektet och rollen för den som frågar, eller felet: sessionen (webben) eller ett känt konto (AI-kopplingen). */
export type MapProjectGate = (tx: MapProjectTransaction, need: MapProjectNeed, write: boolean) => ReturnType<typeof requireMapProjectForAccount>;
export const sessionGate = (proof: ClubProof & { projectId: string }, now: Date): MapProjectGate => (tx, need, write) => requireMapProject(tx, proof, now, need, write);
/**
 * AI-kopplingens väg till det som skapar något i projektet (förslag, laserkörningar): som kontot, men aldrig när ägaren satt
 * projektets AI-läge till bara läsa (`aiMode` READ).
 */
export const aiGate = (accountId: string, projectId: string, now: Date): MapProjectGate => async (tx, need, write) => {
  const access = await requireMapProjectForAccount(tx, accountId, projectId, now, need, write);
  return access.status === "ok" && access.project.aiMode === "READ" ? { status: "forbidden" } as const : access;
};

/** Kontot blir medlem direkt (projektets skapare). */
export async function addMapProjectMember(tx: DbExecutor, input: { projectId: string; accountId: string; role: MapProjectRole; addedBy: string;
  now: Date }): Promise<void> {
  await tx.insert(schema.mapProjectMembers).values({ projectId: input.projectId, accountId: input.accountId, role: input.role,
    addedBy: input.addedBy, addedAt: input.now }).onConflictDoNothing();
}

/**
 * Händelsen i klubbens journal när projektet hör till en klubb. Ett eget projekt har ingen journal utöver ändringsloggen
 * (`map_project_edit`) och medlemslistan.
 */
export async function mapProjectJournal(tx: DbExecutor, project: Pick<MapProjectRow, "clubId">, entry: { action: string; actorAccountId: string;
  details: Record<string, unknown>; now: Date }): Promise<void> {
  if (project.clubId) await clubJournal(tx, { clubId: project.clubId, ...entry });
}

/** Grundfilens namn: kartversionens i arkivet eller projektets eget. */
export async function mapProjectBaseFileName(tx: DbExecutor, project: MapProjectRow): Promise<string | undefined> {
  if (!project.baseVersionId) return project.baseFileName ?? undefined;
  const [version] = await tx.select({ fileName: schema.clubMapVersions.fileName }).from(schema.clubMapVersions)
    .where(eq(schema.clubMapVersions.id, project.baseVersionId));
  return version?.fileName;
}
