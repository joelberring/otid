import { nextCourseVariants, type CourseVariantControls } from "./course-variants";

/**
 * Kartor till starten (PLAN.md steg 61). En plan som tryckantalet, kartbuntslistan och baksidorna läser, så att de tre
 * alltid har samma ordning och samma räkning:
 *
 * - En grupp per bana och variant (gafflad bana) eller per bana (ogafflad), i banans och variantens ordning. Gruppen har
 *   löparna med varianten sorterade på starttid, de lediga starttiderna (vakanser) med den variant en efteranmäld skulle
 *   få, och reservkartor. Tryckantalet är löpare + lediga tider + reserv, och baksidorna är exakt så många sidor.
 * - Varje karta har ett startnummer: löpande nummer i startordningen (starttid, klass, variant, namn), där lediga tider
 *   också får ett nummer så att en efteranmäld inte flyttar de andras nummer. Fri start sist, per klass.
 * - En ledig tid i en gafflad klass får den minst använda varianten i klassen, samma regel som efteranmälan
 *   (`nextCourseVariants`, med gafflingspunkternas avgörande), i tidsordning.
 * - Reserven (ägaren 2026-11-30, ADR-0213 tillägg 2026-12-01): en ogafflad bana (och stafettens sträckor) får som förut reserv per
 *   grupp. En gafflad individuell klass får reserven per klass, och reservkartorna trycks i exakt de varianter som de nästa
 *   efteranmälda i klassen får efter löparna och de lediga tiderna (`classReserveCount`, `nextCourseVariants`). Klasser som
 *   delar bana räknas var för sig, som servern gör (efteranmälans variant räknas per klass).
 *
 * Löpare i en gafflad klass utan giltig variant ingår inte i någon grupp; de står i `missingVariant` (fördela först).
 * Stafett (ADR-0213): en klass per sträcka (`leg`, sträckans bana och varianter), löparna med lag och sträcka och lagets
 * variant (lagets gafflingar). Stafettens kartor står efter de individuella, per klass, sträcka, lagnummer och ordning
 * inom sträckan, så att de individuellas nummer inte ändras av stafetten. Allt här är rent.
 */

export type MapBundleStartMode = "MINUTE" | "MASS" | "FREE";

export interface MapBundleClassInput {
  readonly id: string;
  readonly name: string;
  readonly courseVersionId: string;
  readonly courseName: string;
  /** Banans varianter i visningsordning; tom = inte gafflad. */
  readonly variantCodes: readonly string[];
  readonly startMode: MapBundleStartMode;
  /** Lediga lottade starttider (ISO). */
  readonly vacancies: readonly string[];
  /** Stafett (ADR-0213): sträckan som klassen står för. */
  readonly leg?: number | undefined;
  /** ADR-0217: klassens layout i banläggningen (saknas = huvudlayouten). Grupperna delas per layout. */
  readonly layout?: MapBundleLayout | undefined;
  /** Varianternas kontrollföljder (samma som efteranmälan använder), för gafflingspunkternas avgörande. */
  readonly variants?: readonly CourseVariantControls[] | undefined;
}

/** ADR-0217: en layout i banläggningen (papper och skala) som en klass skrivs ut i. */
export interface MapBundleLayout { readonly id: string; readonly name: string }

/** Stafett (ADR-0213): laget som kartan gäller. */
export interface MapBundleTeam { readonly number: number; readonly name: string }

export interface MapBundleEntryInput {
  readonly id: string;
  readonly name: string;
  readonly club: string | null;
  readonly classId: string;
  /** Lottad tid; null vid fri start eller saknad tid. */
  readonly startTime: string | null;
  readonly variantCode: string | null;
  /** Stafett: sträckan, laget och ordningen inom sträckan (1 om den saknas). */
  readonly leg?: number | undefined;
  readonly team?: MapBundleTeam | undefined;
  readonly legOrder?: number | undefined;
  /**
   * ADR-0217 tillägg 2026-12-03: löparens egen layout (t.ex. större skala), före klassens. Löparens karta hamnar i en egen grupp
   * (bana, variant och den layouten); reserverna och klassens övriga kartor är oförändrade.
   */
  readonly layout?: MapBundleLayout | undefined;
  /** ADR-0213 tillägg 2026-12-03: deltagarens egen bricka för {bricka}; saknas eller null vid hyrbricka eller ingen bricka. */
  readonly card?: string | null | undefined;
}

export type MapReserve = { readonly kind: "PERCENT" | "COUNT"; readonly value: number };
export const DEFAULT_MAP_RESERVE: MapReserve = { kind: "PERCENT", value: 10 };

export interface MapBundleRunnerItem {
  readonly kind: "RUNNER";
  readonly number: number;
  readonly entryId: string;
  readonly name: string;
  readonly club: string | null;
  readonly className: string;
  readonly startTime: string | null;
  readonly team?: MapBundleTeam | undefined;
  readonly leg?: number | undefined;
  /** ADR-0213 tillägg 2026-12-03: brickan för {bricka} (saknas vid hyrbricka eller ingen bricka). */
  readonly card?: string | undefined;
}
export interface MapBundleVacantItem {
  readonly kind: "VACANT";
  readonly number: number;
  readonly className: string;
  readonly startTime: string;
}
export type MapBundleItem = MapBundleRunnerItem | MapBundleVacantItem;

export interface MapBundleGroup {
  readonly courseVersionId: string;
  readonly courseName: string;
  /** Null för en ogafflad bana. */
  readonly variantCode: string | null;
  /** Löpare och lediga tider i kartbuntens ordning (starttid, sedan startnummer). */
  readonly items: readonly MapBundleItem[];
  readonly runnerCount: number;
  readonly vacancyCount: number;
  readonly reserveCount: number;
  /** Tryckantal = löpare + lediga tider + reserv. */
  readonly printCount: number;
  /** ADR-0217: layouten (saknas = huvudlayouten). */
  readonly layout?: MapBundleLayout | undefined;
}

/** En rad i kartbuntslistan: en karta som ska ligga i bunten. */
export interface MapBundleRow {
  readonly number: number;
  readonly entryId: string | null;
  readonly name: string | null;
  readonly club: string | null;
  readonly classId: string;
  readonly className: string;
  readonly courseName: string;
  readonly variantCode: string | null;
  readonly startTime: string | null;
  readonly startMode: MapBundleStartMode;
  readonly team?: MapBundleTeam | undefined;
  readonly leg?: number | undefined;
}

export interface MapBundlePlan {
  readonly groups: readonly MapBundleGroup[];
  /** Alla kartor i startnummerordning. */
  readonly rows: readonly MapBundleRow[];
  readonly missingVariant: readonly { readonly entryId: string; readonly name: string; readonly className: string;
    readonly team?: MapBundleTeam | undefined; readonly leg?: number | undefined }[];
  /** Gafflade individuella klasser: reservkartornas varianter i den ordning de nästa efteranmälda får dem. */
  readonly classReserves: readonly MapClassReserve[];
}

export interface MapClassReserve { readonly classId: string; readonly variantCodes: readonly string[] }

const compare = (left: string, right: string) => left.localeCompare(right, "sv-SE");
const timeOf = (instant: string | null) => instant === null ? Infinity : Date.parse(instant);

/** Reservkartor för en grupp med `base` kartor (ogafflad bana, stafettens sträckor). */
export function mapReserveCount(base: number, reserve: MapReserve): number {
  const value = Math.max(0, Math.floor(reserve.value));
  return reserve.kind === "COUNT" ? value : Math.ceil(base * value / 100);
}

/**
 * Reservkartor för en gafflad klass med `base` kartor (löpare och lediga tider): antal = så många för klassen, procent =
 * av klassens kartor uppåt och minst en när procenten är över noll, så att också en tom klass har en karta till den
 * första efteranmälda.
 */
export function classReserveCount(base: number, reserve: MapReserve): number {
  const value = Math.max(0, Math.floor(reserve.value));
  if (reserve.kind === "COUNT") return value;
  return value === 0 ? 0 : Math.max(1, Math.ceil(base * value / 100));
}

/** Gafflad individuell klass: reserven räknas per klass (`classReserveCount`). */
export const reservePerClass = (raceClass: { readonly variantCodes: readonly string[]; readonly leg?: number | undefined }) =>
  raceClass.variantCodes.length > 0 && raceClass.leg === undefined;

/** En klass i `mapCountsByVariant`: gafflade individuella klasser har sina reservvarianter. */
export interface MapCountClass {
  readonly classId: string;
  readonly leg?: number | undefined;
  readonly variantCodes: readonly string[];
  readonly reserveVariants?: readonly string[] | undefined;
}
export interface MapCountRow { readonly classId: string; readonly leg?: number | undefined; readonly variantCode: string | null }

/**
 * Kartor per variant ("" = ogafflad) för klasserna på en bana (i en layout): kartorna (löpare och lediga tider) och
 * reserven. En klass med `reserveVariants` (gafflad, individuell) bidrar med sina reservvarianter; övriga som förut med
 * `mapReserveCount` på sina kartor per variant. Samma räkning i tryckantalet, banläggningens utskrift och layouterna.
 */
export function mapCountsByVariant(classes: readonly MapCountClass[], rows: readonly MapCountRow[], reserve: MapReserve):
  Map<string, { maps: number; reserves: number }> {
  const key = (classId: string, leg: number | undefined) => `${classId}|${leg ?? ""}`;
  const byClass = new Map(classes.map((row) => [key(row.classId, row.leg), row]));
  const maps = new Map<string, number>();
  const legacy = new Map<string, number>();
  const perClass = new Map<string, number>();
  const add = (map: Map<string, number>, code: string, value: number) => map.set(code, (map.get(code) ?? 0) + value);
  for (const row of classes) for (const code of row.variantCodes) {
    add(maps, code, 0);
    if (row.reserveVariants) add(perClass, code, 0); else add(legacy, code, 0);
  }
  for (const row of classes) for (const code of row.reserveVariants ?? []) add(perClass, code, 1);
  for (const row of rows) {
    const code = row.variantCode ?? "";
    add(maps, code, 1);
    if (!byClass.get(key(row.classId, row.leg))?.reserveVariants) add(legacy, code, 1);
  }
  return new Map([...maps].map(([code, count]) => [code, { maps: count,
    reserves: (legacy.has(code) ? mapReserveCount(legacy.get(code)!, reserve) : 0) + (perClass.get(code) ?? 0) }]));
}

interface Slot { readonly entry?: MapBundleEntryInput; readonly vacancy?: string; readonly raceClass: MapBundleClassInput;
  readonly variantCode: string | null }

export function planMapBundles(input: {
  readonly classes: readonly MapBundleClassInput[];
  readonly entries: readonly MapBundleEntryInput[];
  readonly reserve: MapReserve;
}): MapBundlePlan {
  const slots: Slot[] = [];
  const classReserves: MapClassReserve[] = [];
  const missingVariant: { entryId: string; name: string; className: string; team?: MapBundleTeam; leg?: number }[] = [];
  const classes = [...input.classes].sort((left, right) => compare(left.name, right.name) || compare(left.id, right.id) || (left.leg ?? 0) - (right.leg ?? 0));
  // Deltagarna per klass (och sträcka) en gång, i inmatningens ordning, i stället för en genomgång av alla per klass.
  const byClass = new Map<string, MapBundleEntryInput[]>();
  const classKey = (classId: string, leg: number | null) => `${classId}|${leg ?? ""}`;
  for (const entry of input.entries) {
    const key = classKey(entry.classId, entry.leg ?? null);
    const list = byClass.get(key);
    if (list) list.push(entry); else byClass.set(key, [entry]);
  }
  for (const raceClass of classes) {
    const entries = byClass.get(classKey(raceClass.id, raceClass.leg ?? null)) ?? [];
    const forked = raceClass.variantCodes.length > 0;
    const used: (string | null)[] = [];
    for (const entry of entries) {
      const time = raceClass.startMode === "FREE" ? null : entry.startTime;
      if (!forked) { slots.push({ entry: { ...entry, startTime: time }, raceClass, variantCode: null }); continue; }
      if (entry.variantCode === null || !raceClass.variantCodes.includes(entry.variantCode)) {
        missingVariant.push({ entryId: entry.id, name: entry.name, className: raceClass.name,
          ...(entry.team ? { team: entry.team } : {}), ...(entry.leg !== undefined ? { leg: entry.leg } : {}) });
        continue;
      }
      used.push(entry.variantCode);
      slots.push({ entry: { ...entry, startTime: time }, raceClass, variantCode: entry.variantCode });
    }
    const vacancies = raceClass.startMode === "MINUTE" ? [...raceClass.vacancies].sort((left, right) => Date.parse(left) - Date.parse(right)) : [];
    // Lediga tider och sedan reserverna får varianterna i den ordning de nästa efteranmälda i klassen får dem.
    const reserveCount = reservePerClass(raceClass) ? classReserveCount(used.length + vacancies.length, input.reserve) : 0;
    const next = forked ? nextCourseVariants(raceClass.variantCodes, used, vacancies.length + reserveCount, raceClass.variants) : [];
    for (const [index, vacancy] of vacancies.entries()) slots.push({ vacancy, raceClass, variantCode: next[index] ?? null });
    if (reservePerClass(raceClass)) classReserves.push({ classId: raceClass.id, variantCodes: next.slice(vacancies.length) });
  }
  // Startordning: tid, klass, namn (lediga tider efter löparna samma minut); fri start sist per klass. Varianten ingår inte,
  // så att ett byte av variant inte flyttar startnumren.
  const sortKey = (slot: Slot) => slot.entry ? slot.entry.startTime : slot.vacancy!;
  const relay = (slot: Slot) => slot.raceClass.leg !== undefined;
  slots.sort((left, right) => Number(relay(left)) - Number(relay(right)) || (relay(left)
    ? compare(left.raceClass.name, right.raceClass.name) || compare(left.raceClass.id, right.raceClass.id) || left.raceClass.leg! - right.raceClass.leg! ||
      (left.entry?.team?.number ?? 0) - (right.entry?.team?.number ?? 0) || (left.entry?.legOrder ?? 1) - (right.entry?.legOrder ?? 1) ||
      compare(left.entry?.id ?? "", right.entry?.id ?? "")
    : 0) || timeOf(sortKey(left)) - timeOf(sortKey(right)) ||
    compare(left.raceClass.name, right.raceClass.name) || compare(left.raceClass.id, right.raceClass.id) ||
    Number(!left.entry) - Number(!right.entry) ||
    compare(left.entry?.name ?? "", right.entry?.name ?? "") || compare(left.entry?.id ?? "", right.entry?.id ?? ""));
  const rows: MapBundleRow[] = slots.map((slot, index) => ({ number: index + 1, entryId: slot.entry?.id ?? null,
    name: slot.entry?.name ?? null, club: slot.entry?.club ?? null, classId: slot.raceClass.id, className: slot.raceClass.name,
    courseName: slot.raceClass.courseName, variantCode: slot.variantCode, startTime: slot.entry ? slot.entry.startTime : slot.vacancy!,
    startMode: slot.raceClass.startMode, ...(slot.entry?.team ? { team: slot.entry.team } : {}),
    ...(slot.raceClass.leg !== undefined ? { leg: slot.raceClass.leg } : {}) }));

  const groups = new Map<string, { courseVersionId: string; courseName: string; variantCode: string | null; order: number; items: MapBundleItem[];
    layout?: MapBundleLayout }>();
  // ADR-0217: en grupp per bana, variant och layout (reserverna följer klassens layout); löparens egen layout går före klassens.
  const layoutOf = (raceClass: MapBundleClassInput) => raceClass.layout ? { layout: raceClass.layout } : {};
  const slotLayout = (slot: Slot) => slot.entry?.layout ?? slot.raceClass.layout;
  const variantOrder = new Map<string, readonly string[]>(classes.map((row) => [row.courseVersionId, row.variantCodes]));
  for (const [index, slot] of slots.entries()) {
    const row = rows[index]!;
    const layout = slotLayout(slot);
    const key = `${slot.raceClass.courseVersionId}:${slot.variantCode ?? ""}:${layout?.id ?? ""}`;
    const group = groups.get(key) ?? { courseVersionId: slot.raceClass.courseVersionId, courseName: slot.raceClass.courseName,
      variantCode: slot.variantCode, order: (variantOrder.get(slot.raceClass.courseVersionId) ?? []).indexOf(slot.variantCode ?? ""), items: [],
      ...(layout ? { layout } : {}) };
    group.items.push(slot.entry ? { kind: "RUNNER", number: row.number, entryId: slot.entry.id, name: slot.entry.name,
      club: slot.entry.club, className: slot.raceClass.name, startTime: row.startTime, ...(slot.entry.team ? { team: slot.entry.team } : {}),
      ...(slot.raceClass.leg !== undefined ? { leg: slot.raceClass.leg } : {}), ...(slot.entry.card ? { card: slot.entry.card } : {}) }
      : { kind: "VACANT", number: row.number, className: slot.raceClass.name, startTime: slot.vacancy! });
    groups.set(key, group);
  }
  // Gafflade varianter utan löpare får också en grupp, så att tryckantalet visar dem (reserv eller noll).
  for (const raceClass of classes) for (const code of raceClass.variantCodes) {
    const key = `${raceClass.courseVersionId}:${code}:${raceClass.layout?.id ?? ""}`;
    if (!groups.has(key)) groups.set(key, { courseVersionId: raceClass.courseVersionId, courseName: raceClass.courseName,
      variantCode: code, order: raceClass.variantCodes.indexOf(code), items: [], ...layoutOf(raceClass) });
  }
  const ordered = [...groups.values()].sort((left, right) => compare(left.courseName, right.courseName) ||
    compare(left.courseVersionId, right.courseVersionId) || Number(left.layout !== undefined) - Number(right.layout !== undefined) ||
    compare(left.layout?.name ?? "", right.layout?.name ?? "") || compare(left.layout?.id ?? "", right.layout?.id ?? "") || left.order - right.order);
  // Reserven per bana och layout med samma räkning som banläggningen (`mapCountsByVariant`).
  const reservesOf = new Map(classReserves.map((row) => [row.classId, row.variantCodes]));
  const placeKey = (courseVersionId: string, layout: MapBundleLayout | undefined) => `${courseVersionId}:${layout?.id ?? ""}`;
  const counted = new Map<string, Map<string, { maps: number; reserves: number }>>();
  const countsOf = (courseVersionId: string, layout: MapBundleLayout | undefined) => {
    const place = placeKey(courseVersionId, layout);
    if (!counted.has(place)) {
      const placeClasses = classes.filter((row) => placeKey(row.courseVersionId, row.layout) === place);
      counted.set(place, mapCountsByVariant(placeClasses.map((row) => ({ classId: row.id, leg: row.leg, variantCodes: row.variantCodes,
        ...(row.leg === undefined && reservesOf.has(row.id) ? { reserveVariants: reservesOf.get(row.id)! } : {}) })),
      slots.filter((slot) => placeKey(slot.raceClass.courseVersionId, slot.raceClass.layout) === place)
        .map((slot) => ({ classId: slot.raceClass.id, leg: slot.raceClass.leg, variantCode: slot.variantCode })), input.reserve));
    }
    return counted.get(place)!;
  };
  return {
    groups: ordered.map((group) => {
      const runnerCount = group.items.filter((item) => item.kind === "RUNNER").length;
      const vacancyCount = group.items.length - runnerCount;
      const reserveCount = countsOf(group.courseVersionId, group.layout).get(group.variantCode ?? "")?.reserves ?? 0;
      return { courseVersionId: group.courseVersionId, courseName: group.courseName, variantCode: group.variantCode, items: group.items,
        runnerCount, vacancyCount, reserveCount, printCount: group.items.length + reserveCount, ...(group.layout ? { layout: group.layout } : {}) };
    }),
    rows,
    missingVariant: missingVariant.sort((left, right) => compare(left.className, right.className) || compare(left.name, right.name)),
    classReserves
  };
}

/** Kartbuntslistan per starttid: en grupp per minut; fri start sist, en grupp per klass. */
export function mapBundlesByTime(rows: readonly MapBundleRow[]): { readonly startTime: string | null; readonly rows: readonly MapBundleRow[] }[] {
  const result: { startTime: string | null; classId: string | null; rows: MapBundleRow[] }[] = [];
  for (const row of rows) {
    const minute = row.startTime === null ? null : new Date(Math.floor(Date.parse(row.startTime) / 60_000) * 60_000).toISOString();
    const classId = minute === null ? row.classId : null;
    const last = result.at(-1);
    if (last && last.startTime === minute && last.classId === classId) last.rows.push(row);
    else result.push({ startTime: minute, classId, rows: [row] });
  }
  return result.map(({ startTime, rows: groupRows }) => ({ startTime, rows: groupRows }));
}

/** En klass (stafett: en sträcka) i kartbuntslistan per klass. */
export interface MapBundleClassKey { readonly classId: string; readonly className: string; readonly leg?: number | undefined }

/**
 * Kartbuntslistan per klass och variant (masstart): klasserna i namnordning, varianterna i banans ordning. Stafett: en grupp
 * per sträcka och variant (sträckorna kan ha samma variantkoder), i sträckans ordning; `variantOrder` gäller klassen och sträckan.
 */
export function mapBundlesByClass(rows: readonly MapBundleRow[], variantOrder: (key: MapBundleClassKey) => readonly string[] = () => []):
  { readonly className: string; readonly courseName: string; readonly variantCode: string | null; readonly leg?: number | undefined;
    readonly rows: readonly MapBundleRow[] }[] {
  const groups = new Map<string, { classId: string; className: string; courseName: string; variantCode: string | null; leg?: number; order: number;
    rows: MapBundleRow[] }>();
  for (const row of rows) {
    const key = `${row.classId}\u0000${row.leg ?? ""}\u0000${row.variantCode ?? ""}`;
    const classKey = { classId: row.classId, className: row.className, ...(row.leg !== undefined ? { leg: row.leg } : {}) };
    const group = groups.get(key) ?? { ...classKey, courseName: row.courseName, variantCode: row.variantCode,
      order: variantOrder(classKey).indexOf(row.variantCode ?? ""), rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort((left, right) => compare(left.className, right.className) || compare(left.classId, right.classId) ||
    (left.leg ?? 0) - (right.leg ?? 0) || left.order - right.order || compare(left.variantCode ?? "", right.variantCode ?? ""))
    .map(({ className, courseName, variantCode, leg, rows: groupRows }) => ({ className, courseName, variantCode,
      ...(leg !== undefined ? { leg } : {}), rows: groupRows }));
}

/** En sida i baksidesutskriften: avdelare före varje variant, en sida per karta och reservsidor. */
/** ADR-0217: `layout` = gruppens layout (saknas = huvudlayouten). */
interface MapBackBase { readonly courseName: string; readonly variantCode: string | null; readonly layout?: MapBundleLayout | undefined }
export type MapBackPage =
  | (MapBackBase & { readonly kind: "DIVIDER"; readonly printCount: number })
  | (MapBackBase & { readonly kind: "RUNNER"; readonly item: MapBundleRunnerItem })
  | (MapBackBase & { readonly kind: "VACANT"; readonly item: MapBundleVacantItem })
  | (MapBackBase & { readonly kind: "RESERVE"; readonly index: number });

/** Baksidorna i kartbuntens ordning: per variant en avdelare och sedan exakt tryckantalet sidor. */
export function mapBackPages(groups: readonly Pick<MapBundleGroup, "courseName" | "variantCode" | "items" | "reserveCount" | "printCount" | "layout">[]):
  MapBackPage[] {
  const pages: MapBackPage[] = [];
  for (const group of groups) {
    if (group.printCount === 0) continue;
    const base = { courseName: group.courseName, variantCode: group.variantCode, ...(group.layout ? { layout: group.layout } : {}) };
    pages.push({ kind: "DIVIDER", ...base, printCount: group.printCount });
    for (const item of group.items) pages.push(item.kind === "RUNNER" ? { kind: "RUNNER", ...base, item } : { kind: "VACANT", ...base, item });
    for (let index = 1; index <= group.reserveCount; index += 1) pages.push({ kind: "RESERVE", ...base, index });
  }
  return pages;
}

// ── Ändringar sedan utskriften ──────────────────────────────────────────────────────────────────────────────

/** Det som sparas när en lista skrivs ut: varje löpares karta och tryckantalet per grupp. */
export interface PrintedMapRow {
  readonly entryId: string;
  readonly number: number;
  readonly name: string;
  readonly className: string;
  readonly courseName: string;
  readonly variantCode: string | null;
  readonly startTime: string | null;
}
export interface PrintedMapCount { readonly courseName: string; readonly variantCode: string | null; readonly printCount: number;
  /** ADR-0217: layoutens namn (saknas = huvudlayouten). */
  readonly layout?: string | undefined }
export interface PrintedMapState { readonly rows: readonly PrintedMapRow[]; readonly counts: readonly PrintedMapCount[] }

export function printedMapState(plan: MapBundlePlan): PrintedMapState {
  return {
    rows: plan.rows.flatMap((row) => row.entryId === null || row.name === null ? [] : [{ entryId: row.entryId, number: row.number, name: row.name,
      className: row.className, courseName: row.courseName, variantCode: row.variantCode, startTime: row.startTime }]),
    counts: plan.groups.map((group) => ({ courseName: group.courseName, variantCode: group.variantCode, printCount: group.printCount,
      ...(group.layout ? { layout: group.layout.name } : {}) }))
  };
}

export type MapPrintChange =
  | { readonly kind: "ADDED"; readonly name: string; readonly className: string; readonly variantCode: string | null }
  | { readonly kind: "REMOVED"; readonly name: string; readonly className: string; readonly variantCode: string | null }
  | { readonly kind: "VARIANT"; readonly name: string; readonly className: string; readonly from: string | null; readonly to: string | null }
  | { readonly kind: "CLASS"; readonly name: string; readonly from: string; readonly to: string; readonly variantCode: string | null }
  | { readonly kind: "START_TIME"; readonly name: string; readonly className: string; readonly from: string | null; readonly to: string | null }
  | { readonly kind: "COUNT"; readonly courseName: string; readonly variantCode: string | null; readonly from: number; readonly to: number;
      readonly layout?: string | undefined }
  /** Startnumret har flyttats för så många löpare som fanns förut (t.ex. efter en efteranmälan med fri start). */
  | { readonly kind: "NUMBERS"; readonly count: number };

/**
 * Vad som ändrats sedan listan skrevs ut: nya och borttagna löpare, ändrad variant, klass eller starttid, och (med
 * `counts`) ändrat tryckantal. Flyttade startnummer räknas ihop till en rad.
 */
export function mapPrintChanges(printed: PrintedMapState, current: PrintedMapState, options: { readonly counts?: boolean } = {}): MapPrintChange[] {
  const before = new Map(printed.rows.map((row) => [row.entryId, row]));
  const after = new Map(current.rows.map((row) => [row.entryId, row]));
  const changes: MapPrintChange[] = [];
  for (const row of current.rows) {
    const old = before.get(row.entryId);
    if (!old) { changes.push({ kind: "ADDED", name: row.name, className: row.className, variantCode: row.variantCode }); continue; }
    if (old.className !== row.className) changes.push({ kind: "CLASS", name: row.name, from: old.className, to: row.className, variantCode: row.variantCode });
    else if (old.variantCode !== row.variantCode) changes.push({ kind: "VARIANT", name: row.name, className: row.className, from: old.variantCode, to: row.variantCode });
    if (timeOf(old.startTime) !== timeOf(row.startTime)) changes.push({ kind: "START_TIME", name: row.name, className: row.className,
      from: old.startTime, to: row.startTime });
  }
  const moved = current.rows.filter((row) => before.has(row.entryId) && before.get(row.entryId)!.number !== row.number).length;
  if (moved > 0) changes.push({ kind: "NUMBERS", count: moved });
  for (const row of printed.rows) {
    if (!after.has(row.entryId)) changes.push({ kind: "REMOVED", name: row.name, className: row.className, variantCode: row.variantCode });
  }
  if (options.counts) {
    const key = (row: PrintedMapCount) => `${row.courseName}\u0000${row.variantCode ?? ""}\u0000${row.layout ?? ""}`;
    const old = new Map(printed.counts.map((row) => [key(row), row.printCount]));
    for (const row of current.counts) {
      const from = old.get(key(row)) ?? 0;
      if (from !== row.printCount) changes.push({ kind: "COUNT", courseName: row.courseName, variantCode: row.variantCode, from, to: row.printCount,
        ...(row.layout ? { layout: row.layout } : {}) });
    }
    const now = new Set(current.counts.map(key));
    for (const row of printed.counts) if (!now.has(key(row)) && row.printCount > 0) {
      changes.push({ kind: "COUNT", courseName: row.courseName, variantCode: row.variantCode, from: row.printCount, to: 0, ...(row.layout ? { layout: row.layout } : {}) });
    }
  }
  return changes;
}
