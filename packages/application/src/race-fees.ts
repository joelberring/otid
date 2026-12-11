import { and, asc, desc, eq, getTableColumns, isNull } from "drizzle-orm";
import { schema } from "@o-tid/database";
import type { IofAssignedFee, IofFee, IofServiceRequest } from "@o-tid/iof-xml";
import type { DbExecutor } from "./snapshot";
import { resolveStoredResultHeadStates } from "./result-revision-state";

/**
 * Avgifter (fel efter Stockholm by Night 2026-12-09, migration 0163). Eventor fakturerar efter resultatfilens AssignedFee och
 * tar inte hänsyn till ändringar i Eventors fakturamodul efter uppladdningen, så resultatfilen måste ha avgiften för varje
 * deltagare.
 *
 * - En anmälan från källan (IOF-anmälningslistan eller Eventor) har källans avgifter, med Eventors avgifts-id.
 * - En anmälan som gjorts i O-Tid (efteranmälan, direktanmälan, självregistrering, ny ur okänd bricka) får klassens avgift:
 *   administratörens belopp, annars förvalet = den vanligaste ordinarie avgiften bland klassens anmälningar från källan
 *   (annars klassens Fee ur filen) och tävlingens påslag som en egen efteranmälningsavgift.
 * - En anmälan från källan som saknar avgifter (inläst före avgifterna) får klassens förval utan påslag och markeras, så att
 *   ingen står med 0 kr.
 * - Hyrbricka: avgiften per bricka när O-Tid vet att brickan är hyrd och anmälan inte redan har en hyrbricka från källan.
 * - "Betald på plats": allt på anmälan räknas som betalt (PaidAmount = beloppet).
 * Belopp i hela ören.
 */
export type FeeSource = "IOF" | "EVENTOR";

export interface OwnerFees {
  readonly fees: readonly IofAssignedFee[];
  readonly services: readonly IofServiceRequest[];
}

const RENTAL_NAME = /hyr|rent/i;
type FeeRow = typeof schema.entryFees.$inferSelect;

/** Byter ut källans avgifter för en anmälan eller ett lag (alla tidigare rader för ägaren tas bort). Ger antalet avgifter. */
export async function replaceOwnerFees(tx: DbExecutor, raceId: string, owner: { entryId: string } | { teamId: string },
  source: FeeSource, owned: OwnerFees, now: Date): Promise<number> {
  const ownerColumn = "entryId" in owner ? eq(schema.entryFees.entryId, owner.entryId) : eq(schema.entryFees.teamId, owner.teamId);
  await tx.delete(schema.entryFees).where(and(eq(schema.entryFees.raceId, raceId), ownerColumn));
  const base = { raceId, ...("entryId" in owner ? { entryId: owner.entryId } : { teamId: owner.teamId }), source, createdAt: now };
  const feeValues = (fee: IofFee, paid: number | undefined) => ({
    feeExternalId: fee.id ?? null, name: fee.name, amountMinor: fee.amountMinor ?? null, taxableAmountMinor: fee.taxableAmountMinor ?? null,
    percentage: fee.amountMinor === undefined ? fee.percentage ?? null : null, currency: fee.currency ?? null, late: fee.type === "Late",
    validFrom: fee.validFrom ? new Date(fee.validFrom) : null, validTo: fee.validTo ? new Date(fee.validTo) : null, paidAmountMinor: paid ?? null });
  const rows: (typeof schema.entryFees.$inferInsert)[] = [];
  for (const assigned of owned.fees) {
    rows.push({ ...base, id: crypto.randomUUID(), position: rows.length, kind: "FEE", ...feeValues(assigned.fee, assigned.paidAmountMinor) });
  }
  for (const [serviceIndex, service] of owned.services.entries()) {
    const serviceValues = { kind: "SERVICE" as const, serviceIndex, serviceExternalId: service.serviceId ?? null, serviceName: service.serviceName,
      serviceType: service.serviceType ?? null, quantity: service.quantity };
    if (service.fees.length === 0) rows.push({ ...base, id: crypto.randomUUID(), position: rows.length, ...serviceValues, name: null });
    for (const assigned of service.fees) {
      rows.push({ ...base, id: crypto.randomUUID(), position: rows.length, ...serviceValues, ...feeValues(assigned.fee, assigned.paidAmountMinor) });
    }
  }
  if (rows.length > 0) await tx.insert(schema.entryFees).values(rows);
  return owned.fees.length + owned.services.reduce((sum, service) => sum + service.fees.length, 0);
}

/** Klassens Fee ur en inläst fil (den första ordinarie avgiften med belopp). */
export async function storeImportedClassFee(tx: DbExecutor, raceId: string, classId: string, fees: readonly IofFee[], now: Date) {
  const fee = fees.find(row => row.type === "Normal" && row.amountMinor !== undefined) ?? fees.find(row => row.amountMinor !== undefined);
  if (!fee) return;
  const values = { importedFeeExternalId: fee.id ?? null, importedName: fee.name, importedAmountMinor: fee.amountMinor!, updatedAt: now };
  await tx.insert(schema.classFees).values({ classId, raceId, ...values })
    .onConflictDoUpdate({ target: schema.classFees.classId, set: values });
}

// ————— Uträkningen —————

export interface EffectiveFee {
  readonly feeId?: string;
  readonly name: string;
  readonly amountMinor: number;
  readonly taxableAmountMinor?: number;
  readonly late: boolean;
  readonly paidAmountMinor?: number;
  readonly validFrom?: string;
  readonly validTo?: string;
}

export interface EffectiveService {
  readonly serviceId?: string;
  readonly serviceName: string;
  readonly serviceType?: string;
  readonly quantity: number;
  readonly fees: readonly EffectiveFee[];
}

/**
 * Var avgiften kommer ifrån: SOURCE = källans (Eventor/IOF), O_TID = klassens avgift för en anmälan i O-Tid, MISSING_SOURCE =
 * anmälan från källan utan sparade avgifter (klassens förval), NONE = ingen avgift (klassen saknar belopp).
 */
export type FeeOrigin = "SOURCE" | "O_TID" | "MISSING_SOURCE" | "NONE";

export interface OwnerEffectiveFees {
  readonly origin: FeeOrigin;
  readonly fees: readonly EffectiveFee[];
  readonly services: readonly EffectiveService[];
  readonly totalMinor: number;
  readonly paidMinor: number;
  /** Hyrbricka som O-Tid lade till (brickan hyrd här, inte från källan). */
  readonly rentalAdded: boolean;
}

export interface ClassFeeDefault {
  readonly classId: string;
  readonly className: string;
  /**
   * Förvalet: vanligaste ordinarie avgiften bland klassens anmälningar från källan, annars klassens Fee ur filen, annars den
   * vanligaste ordinarie avgiften i hela tävlingen (en klass utan anmälningar från Eventor).
   */
  readonly base: { readonly feeId?: string; readonly name: string; readonly amountMinor: number; readonly from: "ENTRIES" | "CLASS_FILE" | "RACE" } | null;
  /** Administratörens belopp för anmälningar i O-Tid; null = förvalet + påslaget. */
  readonly amountMinor: number | null;
  /** Det som en anmälan i O-Tid får i klassen (0 = ingen avgift). */
  readonly effectiveMinor: number;
}

export interface RaceFeeSettingsState {
  readonly lateSurchargeMinor: number;
  readonly rentalCardFeeMinor: number;
  readonly currency: string;
}

export interface RaceFees {
  readonly settings: RaceFeeSettingsState;
  readonly classes: readonly ClassFeeDefault[];
  readonly entries: ReadonlyMap<string, OwnerEffectiveFees>;
  readonly teams: ReadonlyMap<string, OwnerEffectiveFees>;
}

function percentOf(base: number, percentage: number): number {
  return Math.round(base * percentage / 100);
}

/** Källans rader för en ägare → avgifter och tjänster; procentavgifter räknas på summan av ägarens fasta avgifter. */
function sourceFees(rows: readonly FeeRow[]): { fees: EffectiveFee[]; services: EffectiveService[] } {
  const fixed = rows.filter(row => row.kind === "FEE" && row.amountMinor !== null).reduce((sum, row) => sum + row.amountMinor!, 0);
  const effective = (row: FeeRow): EffectiveFee => ({ ...(row.feeExternalId ? { feeId: row.feeExternalId } : {}), name: row.name!,
    amountMinor: row.amountMinor ?? (row.percentage !== null ? percentOf(fixed, row.percentage) : 0),
    ...(row.taxableAmountMinor !== null && row.amountMinor !== null ? { taxableAmountMinor: row.taxableAmountMinor } : {}), late: row.late,
    ...(row.paidAmountMinor !== null ? { paidAmountMinor: row.paidAmountMinor } : {}),
    ...(row.validFrom ? { validFrom: row.validFrom.toISOString() } : {}), ...(row.validTo ? { validTo: row.validTo.toISOString() } : {}) });
  const fees = rows.filter(row => row.kind === "FEE").map(effective);
  const services = new Map<number, EffectiveService & { fees: EffectiveFee[] }>();
  for (const row of rows.filter(candidate => candidate.kind === "SERVICE")) {
    const service = services.get(row.serviceIndex!) ?? { ...(row.serviceExternalId ? { serviceId: row.serviceExternalId } : {}),
      serviceName: row.serviceName!, ...(row.serviceType ? { serviceType: row.serviceType } : {}), quantity: row.quantity ?? 1, fees: [] };
    if (row.name !== null) service.fees.push(effective(row));
    services.set(row.serviceIndex!, service);
  }
  return { fees, services: [...services.values()] };
}

/**
 * Den högsta avgiften en anmälan i klassen har från källan (summan av fasta avgifter utom hyrbricka): efteranmälningsavgiften när
 * någon efteranmält sig i Eventor (en förhöjd avgift, eller ordinarie + efteranmälningsavgift). Lika summa → den vanligaste.
 */
function raisedFee(owners: readonly (readonly FeeRow[])[]): { totalMinor: number; fees: EffectiveFee[] } | undefined {
  const counts = new Map<string, { totalMinor: number; fees: EffectiveFee[]; count: number }>();
  for (const rows of owners) {
    const fixed = rows.filter(row => row.kind === "FEE" && row.amountMinor !== null && !RENTAL_NAME.test(row.name ?? ""));
    if (fixed.length === 0) continue;
    const fees: EffectiveFee[] = fixed.map(row => ({ ...(row.feeExternalId ? { feeId: row.feeExternalId } : {}), name: row.name!,
      amountMinor: row.amountMinor!, late: row.late }));
    const key = fees.map(fee => `${fee.feeId ?? ""}|${fee.name}|${fee.amountMinor}|${fee.late}`).join(";");
    const current = counts.get(key) ?? { totalMinor: fees.reduce((sum, fee) => sum + fee.amountMinor, 0), fees, count: 0 };
    current.count += 1;
    counts.set(key, current);
  }
  const best = [...counts.values()].sort((left, right) => right.totalMinor - left.totalMinor || right.count - left.count)[0];
  return best ? { totalMinor: best.totalMinor, fees: best.fees } : undefined;
}

/** Den vanligaste ordinarie avgiften (fast belopp, inte efteranmälan); lika många → lägst belopp. */
function mostCommonFee(owners: readonly (readonly FeeRow[])[]) {
  const counts = new Map<string, { feeId?: string; name: string; amountMinor: number; count: number }>();
  for (const rows of owners) {
    const first = rows.find(row => row.kind === "FEE" && !row.late && row.amountMinor !== null);
    if (!first) continue;
    const key = `${first.feeExternalId ?? ""}|${first.name}|${first.amountMinor}`;
    const current = counts.get(key) ?? { ...(first.feeExternalId ? { feeId: first.feeExternalId } : {}), name: first.name!,
      amountMinor: first.amountMinor!, count: 0 };
    current.count += 1;
    counts.set(key, current);
  }
  const best = [...counts.values()].sort((left, right) => right.count - left.count || left.amountMinor - right.amountMinor)[0];
  return best ? { ...(best.feeId ? { feeId: best.feeId } : {}), name: best.name, amountMinor: best.amountMinor } : undefined;
}

function finish(origin: FeeOrigin, fees: EffectiveFee[], services: EffectiveService[], paidOnSite: boolean, rentalAdded: boolean)
  : OwnerEffectiveFees {
  const paid = (fee: EffectiveFee): EffectiveFee => paidOnSite ? { ...fee, paidAmountMinor: fee.amountMinor } : fee;
  const allFees = fees.map(paid);
  const allServices = services.map(service => ({ ...service, fees: service.fees.map(paid) }));
  const every = [...allFees, ...allServices.flatMap(service => service.fees)];
  return { origin: every.length === 0 ? "NONE" : origin, fees: allFees, services: allServices,
    totalMinor: every.reduce((sum, fee) => sum + fee.amountMinor, 0),
    paidMinor: every.reduce((sum, fee) => sum + (fee.paidAmountMinor ?? 0), 0), rentalAdded };
}

export async function loadRaceFeeSettings(tx: DbExecutor, raceId: string): Promise<RaceFeeSettingsState> {
  const [row] = await tx.select().from(schema.raceFeeSettings).where(eq(schema.raceFeeSettings.raceId, raceId));
  return { lateSurchargeMinor: row?.lateSurchargeMinor ?? 0, rentalCardFeeMinor: row?.rentalCardFeeMinor ?? 0, currency: row?.currency ?? "SEK" };
}

/** Avgifterna för alla anmälningar och lag i loppet (också strukna; anroparen väljer vilka som räknas). */
export async function loadRaceFees(tx: DbExecutor, raceId: string): Promise<RaceFees> {
  const settings = await loadRaceFeeSettings(tx, raceId);
  // En efter en: frågorna går i anroparens transaktion (en anslutning).
  const classRows = await tx.select({ id: schema.classes.id, name: schema.classes.name }).from(schema.classes)
    .where(eq(schema.classes.raceId, raceId)).orderBy(asc(schema.classes.name));
  const classFeeRows = await tx.select().from(schema.classFees).where(eq(schema.classFees.raceId, raceId));
  const entryRows = await tx.select({ id: schema.entries.id, classId: schema.entries.classId, teamId: schema.entries.teamId,
    externalSource: schema.entries.externalSource, paidOnSiteAt: schema.entries.paidOnSiteAt }).from(schema.entries)
    .where(eq(schema.entries.raceId, raceId));
  const teamRows = await tx.select({ id: schema.teams.id, classId: schema.teams.classId, externalSource: schema.teams.externalSource })
    .from(schema.teams).where(eq(schema.teams.raceId, raceId));
  const feeRows = await tx.select().from(schema.entryFees).where(eq(schema.entryFees.raceId, raceId)).orderBy(asc(schema.entryFees.position));
  const rentalRows = await tx.select({ entryId: schema.cardAssignments.entryId }).from(schema.cardAssignments)
    .where(and(eq(schema.cardAssignments.raceId, raceId), eq(schema.cardAssignments.active, true), eq(schema.cardAssignments.isRental, true)));
  const rowsByEntry = new Map<string, FeeRow[]>(), rowsByTeam = new Map<string, FeeRow[]>();
  for (const row of feeRows) {
    const map = row.entryId ? rowsByEntry : rowsByTeam;
    const key = (row.entryId ?? row.teamId)!;
    map.set(key, [...(map.get(key) ?? []), row]);
  }
  const rental = new Set(rentalRows.map(row => row.entryId));
  const classFeeById = new Map(classFeeRows.map(row => [row.classId, row]));
  const importedTeams = new Set(teamRows.filter(row => row.externalSource !== null).map(row => row.id));
  const teamPaid = new Map<string, boolean>();
  for (const entry of entryRows) if (entry.teamId && entry.paidOnSiteAt) teamPaid.set(entry.teamId, true);

  const raceCommon = mostCommonFee([...entryRows.filter(entry => !entry.teamId).map(entry => rowsByEntry.get(entry.id) ?? []),
    ...teamRows.map(team => rowsByTeam.get(team.id) ?? [])]);
  /** Klassens förhöjda avgift ur Eventor (efteranmälda där), som anmälningar i O-Tid får (ägaren 2026-12-11). */
  const lateByClass = new Map<string, EffectiveFee[]>();
  const classes: ClassFeeDefault[] = classRows.map(raceClass => {
    const owners = [...entryRows.filter(entry => entry.classId === raceClass.id && !entry.teamId).map(entry => rowsByEntry.get(entry.id) ?? []),
      ...teamRows.filter(team => team.classId === raceClass.id).map(team => rowsByTeam.get(team.id) ?? [])];
    const common = mostCommonFee(owners);
    const imported = classFeeById.get(raceClass.id);
    const base = common ? { ...common, from: "ENTRIES" as const }
      : imported?.importedAmountMinor != null ? { ...(imported.importedFeeExternalId ? { feeId: imported.importedFeeExternalId } : {}),
        name: imported.importedName ?? "Anmälningsavgift", amountMinor: imported.importedAmountMinor, from: "CLASS_FILE" as const }
      : raceCommon ? { ...raceCommon, from: "RACE" as const } : null;
    const amountMinor = imported?.amountMinor ?? null;
    const raised = raisedFee(owners);
    const lateFrom = raised && raised.totalMinor > (base?.amountMinor ?? 0) ? raised : null;
    if (lateFrom) lateByClass.set(raceClass.id, lateFrom.fees);
    return { classId: raceClass.id, className: raceClass.name, base, amountMinor,
      effectiveMinor: amountMinor ?? (lateFrom ? lateFrom.totalMinor
        : base ? base.amountMinor + settings.lateSurchargeMinor : settings.lateSurchargeMinor) };
  });
  const classById = new Map(classes.map(row => [row.classId, row]));

  /** Klassens avgift för en anmälan i O-Tid (`late` = med påslag) eller för en källanmälan utan avgifter (utan påslag). */
  const classFees = (classId: string, late: boolean): EffectiveFee[] => {
    const raceClass = classById.get(classId);
    if (!raceClass) return [];
    if (late && raceClass.amountMinor !== null) {
      return raceClass.amountMinor > 0 ? [{ name: "Efteranmälan i O-Tid", amountMinor: raceClass.amountMinor, late: true }] : [];
    }
    // Ägaren 2026-12-11: «alla som anmälde sig på plats eller genom O-Tids egen anmälan ska få förhöjd avgift» – samma avgift
    // som klassens efteranmälda i Eventor (t.ex. 180 kr i stället för 120 kr), med Eventors avgifts-id.
    const raisedFees = late ? lateByClass.get(classId) : undefined;
    if (raisedFees) return raisedFees;
    const base = raceClass.base ? [{ ...(raceClass.base.feeId ? { feeId: raceClass.base.feeId } : {}), name: raceClass.base.name,
      amountMinor: raceClass.base.amountMinor, late: false }] : [];
    return late && settings.lateSurchargeMinor > 0
      ? [...base, { name: "Efteranmälningsavgift", amountMinor: settings.lateSurchargeMinor, late: true }] : base;
  };
  const rentalService = (rows: readonly FeeRow[], fees: readonly EffectiveFee[], entryId: string): EffectiveService | undefined => {
    if (!rental.has(entryId) || settings.rentalCardFeeMinor <= 0) return undefined;
    const fromSource = rows.some(row => RENTAL_NAME.test(row.name ?? "") || RENTAL_NAME.test(row.serviceName ?? "")) ||
      fees.some(fee => RENTAL_NAME.test(fee.name));
    if (fromSource) return undefined;
    return { serviceName: "Hyrbricka", quantity: 1, fees: [{ name: "Hyrbricka", amountMinor: settings.rentalCardFeeMinor, late: false }] };
  };

  const entries = new Map<string, OwnerEffectiveFees>();
  for (const entry of entryRows) {
    const rows = rowsByEntry.get(entry.id) ?? [];
    const imported = entry.externalSource !== null || (entry.teamId !== null && importedTeams.has(entry.teamId));
    let origin: FeeOrigin, fees: EffectiveFee[], services: EffectiveService[];
    if (rows.length > 0) { ({ fees, services } = sourceFees(rows)); origin = "SOURCE"; }
    else if (entry.teamId) { fees = []; services = []; origin = imported ? "SOURCE" : "O_TID"; }
    else if (imported) { fees = classFees(entry.classId, false); services = []; origin = "MISSING_SOURCE"; }
    else { fees = classFees(entry.classId, true); services = []; origin = "O_TID"; }
    const added = rentalService(rows, fees, entry.id);
    entries.set(entry.id, finish(origin, fees, added ? [...services, added] : services, entry.paidOnSiteAt !== null, !!added));
  }
  const teams = new Map<string, OwnerEffectiveFees>();
  for (const team of teamRows) {
    const rows = rowsByTeam.get(team.id) ?? [];
    const imported = importedTeams.has(team.id);
    const { fees, services } = rows.length > 0 ? sourceFees(rows)
      : { fees: classFees(team.classId, !imported), services: [] };
    teams.set(team.id, finish(rows.length > 0 ? "SOURCE" : imported ? "MISSING_SOURCE" : "O_TID", fees, services, teamPaid.get(team.id) === true, false));
  }
  return { settings, classes, entries, teams };
}

/** Avgifterna i resultatfilens form (`AssignedFee`, `ServiceRequest`), med tävlingens valuta. */
export function iofFees(owner: OwnerEffectiveFees | undefined, currency: string)
  : { assignedFees?: IofAssignedFee[]; serviceRequests?: IofServiceRequest[] } {
  if (!owner) return {};
  const assigned = (fee: EffectiveFee): IofAssignedFee => ({ fee: { ...(fee.feeId ? { id: fee.feeId } : {}), name: fee.name,
    amountMinor: fee.amountMinor, ...(fee.taxableAmountMinor !== undefined ? { taxableAmountMinor: fee.taxableAmountMinor } : {}), currency,
    type: fee.late ? "Late" : "Normal", ...(fee.validFrom ? { validFrom: fee.validFrom } : {}), ...(fee.validTo ? { validTo: fee.validTo } : {}) },
  ...(fee.paidAmountMinor !== undefined ? { paidAmountMinor: fee.paidAmountMinor } : {}) });
  return { ...(owner.fees.length > 0 ? { assignedFees: owner.fees.map(assigned) } : {}),
    ...(owner.services.length > 0 ? { serviceRequests: owner.services.map(service => ({ ...(service.serviceId ? { serviceId: service.serviceId } : {}),
      serviceName: service.serviceName, ...(service.serviceType ? { serviceType: service.serviceType } : {}), quantity: service.quantity,
      fees: service.fees.map(assigned) })) } : {}) };
}

/**
 * Deltagarna som kommer med i resultatfilen: inte strukna och med ett aktivt publicerat resultat (samma urval som exporten,
 * `result-list-export.ts`). Används av översikten.
 */
export async function entriesInResultFile(tx: Parameters<typeof resolveStoredResultHeadStates>[0], raceId: string): Promise<Set<string>> {
  const latest = tx.selectDistinctOn([schema.resultRevisions.entryId], { ...getTableColumns(schema.resultRevisions) })
    .from(schema.resultRevisions)
    .innerJoin(schema.entries, and(eq(schema.entries.id, schema.resultRevisions.entryId), isNull(schema.entries.struckAt)))
    .where(and(eq(schema.resultRevisions.raceId, raceId), eq(schema.resultRevisions.published, true)))
    .orderBy(asc(schema.resultRevisions.entryId), desc(schema.resultRevisions.revision), desc(schema.resultRevisions.id))
    .as("fee_result_file_latest");
  const heads = await tx.select().from(latest).limit(20_001);
  if (heads.length > 20_000) throw new Error("För många resultathuvuden");
  const included = new Set<string>();
  for (const state of await resolveStoredResultHeadStates(tx, raceId, heads)) {
    if (state.state === "ACTIVE_RESULT") included.add(state.head.entryId);
  }
  return included;
}
