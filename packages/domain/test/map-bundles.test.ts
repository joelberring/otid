import { describe, expect, it } from "vitest";
import {
  classReserveCount, forkingReadiness, generateForkingVariants, leastUsedCourseVariant, mapBackPages, mapBundlesByClass, mapBundlesByTime,
  mapCountsByVariant, mapPrintChanges, mapReserveCount, nextCourseVariants, planMapBundles, printedMapState, type CourseForking, type MapBundleClassInput, type MapBundleEntryInput
} from "../src";

const at = (minute: number) => new Date(Date.parse("2026-12-09T17:00:00.000Z") + minute * 60_000).toISOString();
const h21: MapBundleClassInput = { id: "c-h21", name: "H21", courseVersionId: "v-lang", courseName: "Lång", variantCodes: ["AC", "AD", "BC", "BD"],
  startMode: "MINUTE", vacancies: [at(4), at(6)] };
const d21: MapBundleClassInput = { id: "c-d21", name: "D21", courseVersionId: "v-kort", courseName: "Kort", variantCodes: [],
  startMode: "MINUTE", vacancies: [] };
const runner = (id: string, name: string, classId: string, minute: number | null, variantCode: string | null): MapBundleEntryInput =>
  ({ id, name, club: "OK Natt", classId, startTime: minute === null ? null : at(minute), variantCode });
const entries = [
  runner("e1", "Ada Ek", "c-h21", 0, "AC"), runner("e2", "Bo Lind", "c-h21", 1, "AD"), runner("e3", "Cia Holm", "c-h21", 2, "BC"),
  runner("e4", "Dan Berg", "c-h21", 3, "AC"), runner("e5", "Eva Sjö", "c-d21", 0, null), runner("e6", "Fia Strand", "c-h21", 5, null)
];

describe("kartbuntsplan (steg 61)", () => {
  it("räknar tryckantal per variant med löpare, lediga tider och reserv", () => {
    const plan = planMapBundles({ classes: [h21, d21], entries, reserve: { kind: "COUNT", value: 1 } });
    const count = (variant: string | null) => plan.groups.find(group => group.variantCode === variant && group.courseName ===
      (variant ? "Lång" : "Kort"))!;
    // AC har Ada och Dan; de lediga tiderna 17:04 och 17:06 får de minst använda varianterna (BD, sedan AD). Den gafflade
    // klassens reserv (1 för klassen) får varianten som nästa efteranmälda får (BC); den ogafflade banan har reserv per bana.
    expect(count("AC")).toMatchObject({ runnerCount: 2, vacancyCount: 0, reserveCount: 0, printCount: 2 });
    expect(count("BD")).toMatchObject({ runnerCount: 0, vacancyCount: 1, reserveCount: 0, printCount: 1 });
    expect(count("AD")).toMatchObject({ runnerCount: 1, vacancyCount: 1, reserveCount: 0, printCount: 2 });
    expect(count("BC")).toMatchObject({ runnerCount: 1, vacancyCount: 0, reserveCount: 1, printCount: 2 });
    expect(count(null)).toMatchObject({ runnerCount: 1, printCount: 2 });
    expect(plan.classReserves).toEqual([{ classId: "c-h21", variantCodes: ["BC"] }]);
    // Fia saknar variant och ingår inte förrän hon fått en.
    expect(plan.missingVariant).toEqual([{ entryId: "e6", name: "Fia Strand", className: "H21" }]);
    expect(plan.groups.map(group => `${group.courseName}-${group.variantCode ?? ""}`)).toEqual(["Kort-", "Lång-AC", "Lång-AD", "Lång-BC", "Lång-BD"]);
  });

  it("B5: går igenom deltagarna en gång, inte en gång per klass (många klasser och deltagare)", () => {
    const classes: MapBundleClassInput[] = Array.from({ length: 200 }, (_, index) => ({ id: `c${index}`, name: `K${String(index).padStart(3, "0")}`,
      courseVersionId: `v${index}`, courseName: `Bana ${index}`, variantCodes: [], startMode: "MINUTE", vacancies: [] }));
    let reads = 0;
    const many = Array.from({ length: 2000 }, (_, index) => {
      const entry = runner(`e${index}`, `Löpare ${index}`, `c${index % 200}`, index % 60, null);
      return Object.defineProperty({ ...entry }, "classId", { get: () => { reads += 1; return entry.classId; }, enumerable: true });
    });
    const plan = planMapBundles({ classes, entries: many, reserve: { kind: "COUNT", value: 0 } });
    expect(plan.rows).toHaveLength(2000);
    // Samma klass som förut för varje löpare.
    expect(plan.rows.every(row => row.classId === `c${Number(row.entryId!.slice(1)) % 200}`)).toBe(true);
    // Förut lästes klassen 200 × 2000 gånger.
    expect(reads).toBeLessThan(10 * many.length);
  });

  it("reserv i procent avrundas uppåt per grupp", () => {
    expect(mapReserveCount(23, { kind: "PERCENT", value: 10 })).toBe(3);
    expect(mapReserveCount(0, { kind: "PERCENT", value: 10 })).toBe(0);
    expect(mapReserveCount(5, { kind: "COUNT", value: 2 })).toBe(2);
  });

  it("startnummer i startordning, lediga tider får egna nummer och listan grupperas per minut", () => {
    const plan = planMapBundles({ classes: [h21, d21], entries, reserve: { kind: "PERCENT", value: 0 } });
    expect(plan.rows.map(row => [row.number, row.name ?? "ledig", row.className, row.variantCode])).toEqual([
      [1, "Eva Sjö", "D21", null], [2, "Ada Ek", "H21", "AC"], [3, "Bo Lind", "H21", "AD"], [4, "Cia Holm", "H21", "BC"],
      [5, "Dan Berg", "H21", "AC"], [6, "ledig", "H21", "BD"], [7, "ledig", "H21", "AD"]]);
    const minutes = mapBundlesByTime(plan.rows);
    expect(minutes[0]!.rows.map(row => row.name)).toEqual(["Eva Sjö", "Ada Ek"]);
    expect(minutes).toHaveLength(6);
  });

  it("masstart: per klass och variant i banans ordning", () => {
    const mass = { ...h21, startMode: "MASS" as const, vacancies: [] };
    const plan = planMapBundles({ classes: [mass], entries: entries.filter(entry => entry.classId === "c-h21"), reserve: { kind: "COUNT", value: 0 } });
    const groups = mapBundlesByClass(plan.rows, () => mass.variantCodes);
    expect(groups.map(group => [group.variantCode, group.rows.map(row => row.name)])).toEqual([
      ["AC", ["Ada Ek", "Dan Berg"]], ["AD", ["Bo Lind"]], ["BC", ["Cia Holm"]]]);
  });

  it("baksidorna: en avdelare per variant och exakt tryckantalet sidor i kartbuntens ordning", () => {
    const plan = planMapBundles({ classes: [h21, d21], entries, reserve: { kind: "COUNT", value: 1 } });
    const pages = mapBackPages(plan.groups);
    const bc = plan.groups.find(group => group.variantCode === "BC")!;
    const start = pages.findIndex(page => page.kind === "DIVIDER" && page.variantCode === "BC");
    expect(pages[start]).toMatchObject({ kind: "DIVIDER", printCount: 2 });
    expect(pages.slice(start + 1, start + 1 + bc.printCount).map(page => page.kind === "RUNNER" ? page.item.name : page.kind))
      .toEqual(["Cia Holm", "RESERVE"]);
    for (const group of plan.groups) {
      expect(pages.filter(page => page.kind !== "DIVIDER" && page.courseName === group.courseName && page.variantCode === group.variantCode))
        .toHaveLength(group.printCount);
    }
  });

  it("ändringar sedan utskriften: variantbyte, efteranmäld och nytt tryckantal", () => {
    const reserve = { kind: "COUNT" as const, value: 0 };
    const before = printedMapState(planMapBundles({ classes: [h21, d21], entries, reserve }));
    const changed = entries.map(entry => entry.id === "e4" ? { ...entry, variantCode: "BD" } : entry);
    const after = printedMapState(planMapBundles({ classes: [{ ...h21, vacancies: [at(6)] }, d21],
      entries: [...changed, runner("e7", "Gun Ås", "c-h21", 4, "BD")], reserve }));
    const changes = mapPrintChanges(before, after, { counts: true });
    expect(changes).toContainEqual({ kind: "VARIANT", name: "Dan Berg", className: "H21", from: "AC", to: "BD" });
    expect(changes).toContainEqual({ kind: "ADDED", name: "Gun Ås", className: "H21", variantCode: "BD" });
    // Den lediga tiden 17:06 får nu AC (minst använd), så AD har en karta mindre och BD en mer.
    expect(changes).toContainEqual({ kind: "COUNT", courseName: "Lång", variantCode: "AD", from: 2, to: 1 });
    expect(changes).toContainEqual({ kind: "COUNT", courseName: "Lång", variantCode: "BD", from: 1, to: 2 });
    expect(mapPrintChanges(before, before, { counts: true })).toEqual([]);
  });
});

describe("kontroll före tävlingen (steg 61)", () => {
  const forking: CourseForking = { items: [{ kind: "CONTROL", code: 31 }, { kind: "FORK", branches: [[41], [42]] },
    { kind: "CONTROL", code: 32 }, { kind: "FORK", branches: [[51], [52]] }, { kind: "CONTROL", code: 33 }] };
  const variants = generateForkingVariants(forking);
  const choices = new Map(variants.map(variant => [variant.code, variant.choices]));
  const codes = variants.map(variant => variant.code);

  it("jämn fördelning utan saknade varianter är ok", () => {
    const result = forkingReadiness({ variantCodes: codes, forking, choices, classes: [{ name: "H21", runnerVariants: ["AC", "AD", "BC", "BD"] }] });
    expect(result).toMatchObject({ ok: true, unusedVariants: [], missingVariant: [], uneven: [], variantCount: 4 });
  });

  it("ojämn gafflingspunkt, saknad variant och oanvänd variant", () => {
    const result = forkingReadiness({ variantCodes: codes, forking, choices,
      classes: [{ name: "H21", runnerVariants: ["AC", "AD", "AC", "AD", "BC", null] }] });
    expect(result.ok).toBe(false);
    expect(result.missingVariant).toEqual([{ className: "H21", count: 1 }]);
    expect(result.unusedVariants).toEqual(["BD"]);
    expect(result.unusedExpected).toBe(false);
    expect(result.uneven).toEqual([{ className: "H21", point: 1, counts: [{ letters: "A", count: 4 }, { letters: "B", count: 1 }] }]);
  });

  it("färre löpare än varianter: oanvända varianter är väntade", () => {
    const result = forkingReadiness({ variantCodes: codes, forking, choices, classes: [{ name: "H21", runnerVariants: ["AC", "BD"] }] });
    expect(result).toMatchObject({ ok: true, unusedExpected: true, unusedVariants: ["AD", "BC"] });
  });

  it("inga anmälda än: antalet löpare är noll (arbetsytan skriver inte \"klar för start\"), strukna räknas av den som anropar", () => {
    expect(forkingReadiness({ variantCodes: codes, forking, choices, classes: [{ name: "H21", runnerVariants: [] }] }))
      .toMatchObject({ ok: true, runnerCount: 0, unusedVariants: codes });
    expect(forkingReadiness({ variantCodes: codes, forking, choices, classes: [{ name: "H21", runnerVariants: ["AC", null] }, { name: "D21", runnerVariants: ["BD"] }] })
      .runnerCount).toBe(3);
  });

  it("för många varianter och bokstäver", () => {
    const many = Array.from({ length: 101 }, (_value, index) => `V${index}`);
    expect(forkingReadiness({ variantCodes: many, classes: [] })).toMatchObject({ tooManyVariants: true, ok: false });
    const letters: CourseForking = { items: Array.from({ length: 7 }, (_value, index) => ({ kind: "FORK" as const,
      branches: [[100 + index * 4], [101 + index * 4], [102 + index * 4], [103 + index * 4]] })) };
    expect(forkingReadiness({ variantCodes: ["A"], forking: letters, classes: [] }).tooManyLetters).toBe(true);
  });
});

describe("kartbuntsplan för stafett (ADR-0213)", () => {
  const legClass = (leg: number, codes: string[]): MapBundleClassInput => ({ id: "c-staf", name: "H21 stafett", courseVersionId: `v-leg${leg}`,
    courseName: `Sträcka ${leg}`, variantCodes: codes, startMode: leg === 1 ? "MASS" : "FREE", vacancies: [], leg });
  const legRunner = (id: string, team: number, leg: number, variantCode: string | null): MapBundleEntryInput =>
    ({ id, name: `Löpare ${id}`, club: "OK Lag", classId: "c-staf", startTime: leg === 1 ? at(0) : null, variantCode, leg,
      team: { number: team, name: `Lag ${team}` }, legOrder: 1 });

  it("en grupp per sträckans bana och lagets variant, efter de individuella, i lagnummerordning", () => {
    const plan = planMapBundles({ classes: [{ ...h21, vacancies: [] }, legClass(1, ["A", "B"]), legClass(2, [])], reserve: { kind: "COUNT", value: 0 },
      entries: [...entries.slice(0, 2), legRunner("r12a", 12, 1, "B"), legRunner("r3a", 3, 1, "A"), legRunner("r12b", 12, 2, null), legRunner("r3b", 3, 2, null),
        legRunner("r7a", 7, 1, null)] });
    // De individuella först (nummer 1 och 2 som förut), sedan sträcka 1 och 2 i lagnummerordning.
    expect(plan.rows.map(row => row.entryId)).toEqual(["e1", "e2", "r3a", "r12a", "r3b", "r12b"]);
    expect(plan.rows[2]).toMatchObject({ number: 3, team: { number: 3, name: "Lag 3" }, leg: 1, variantCode: "A", courseName: "Sträcka 1" });
    const group = plan.groups.find(row => row.courseName === "Sträcka 1" && row.variantCode === "B")!;
    expect(group.items).toEqual([expect.objectContaining({ kind: "RUNNER", entryId: "r12a", team: { number: 12, name: "Lag 12" }, leg: 1 })]);
    expect(plan.groups.find(row => row.courseName === "Sträcka 2")!.items.map(item => item.kind === "RUNNER" ? item.entryId : "")).toEqual(["r3b", "r12b"]);
    // Lag 7 saknar variant på den gafflade sträckan.
    expect(plan.missingVariant).toEqual([{ entryId: "r7a", name: "Löpare r7a", className: "H21 stafett", team: { number: 7, name: "Lag 7" }, leg: 1 }]);
  });
  it("listan per klass: sträckor med samma variantkoder slås inte ihop, varianterna i varje sträckas ordning", () => {
    // Sträcka 1 har ordningen B, A; sträcka 2 A, B; båda sträckorna har samma bokstäver.
    const plan = planMapBundles({ classes: [legClass(1, ["B", "A"]), legClass(2, ["A", "B"])], reserve: { kind: "COUNT", value: 0 },
      entries: [legRunner("r1a", 1, 1, "A"), legRunner("r2a", 2, 1, "B"), legRunner("r1b", 1, 2, "B"), legRunner("r2b", 2, 2, "A")] });
    const order = new Map([["c-staf:1", ["B", "A"]], ["c-staf:2", ["A", "B"]]]);
    const groups = mapBundlesByClass(plan.rows, key => order.get(`${key.classId}:${key.leg}`) ?? []);
    expect(groups.map(group => [group.leg, group.variantCode, group.rows.map(row => row.entryId)])).toEqual([
      [1, "B", ["r2a"]], [1, "A", ["r1a"]], [2, "A", ["r2b"]], [2, "B", ["r1b"]]]);
  });
});

/** ADR-0217: klassens layout i banläggningen delar grupperna; reserverna följer klassen. */
describe("kartbuntar per layout", () => {
  it("två klasser på samma bana i olika layouter ger en grupp var med egen reserv och eget tryckantal", () => {
    const elit = { id: "elit", name: "Elit A3" };
    const h20: MapBundleClassInput = { id: "c-h20", name: "H20", courseVersionId: "v-kort", courseName: "Kort", variantCodes: [], startMode: "MINUTE", vacancies: [] };
    const plan = planMapBundles({ classes: [{ ...d21, layout: elit }, h20], reserve: { kind: "COUNT", value: 1 },
      entries: [runner("e1", "Ada Ek", "c-d21", 0, null), runner("e2", "Bo Lind", "c-h20", 1, null), runner("e3", "Cia Holm", "c-h20", 2, null)] });
    expect(plan.groups.map(group => [group.courseName, group.layout?.name ?? "", group.runnerCount, group.printCount])).toEqual([
      ["Kort", "", 2, 3], ["Kort", "Elit A3", 1, 2]]);
    const pages = mapBackPages(plan.groups);
    expect(pages.filter(page => page.layout?.id === "elit").map(page => page.kind)).toEqual(["DIVIDER", "RUNNER", "RESERVE"]);
    // Utan layouter är planen (och hashen av den) som förut: inget layout-fält.
    const before = planMapBundles({ classes: [d21, h20], reserve: { kind: "COUNT", value: 1 }, entries: [runner("e1", "Ada Ek", "c-d21", 0, null)] });
    expect(before.groups.every(group => !("layout" in group))).toBe(true);
    expect(printedMapState(before).counts.every(row => !("layout" in row))).toBe(true);
    // Ändrat tryckantal i en layout sägs med layoutens namn.
    const changes = mapPrintChanges(printedMapState(before), printedMapState(plan), { counts: true });
    expect(changes).toEqual(expect.arrayContaining([{ kind: "COUNT", courseName: "Kort", variantCode: null, from: 0, to: 2, layout: "Elit A3" }]));
  });

  it("en löpare med egen layout (tillägg 2026-12-03) får en egen grupp utan reserv; klassens grupp och reserv är oförändrade", () => {
    const a3 = { id: "a3", name: "A3 1:7 500" };
    const h20: MapBundleClassInput = { id: "c-h20", name: "H20", courseVersionId: "v-kort", courseName: "Kort", variantCodes: [], startMode: "MINUTE", vacancies: [] };
    const entries = [runner("e1", "Bo Lind", "c-h20", 1, null), runner("e2", "Cia Holm", "c-h20", 2, null), runner("e3", "Dan Ek", "c-h20", 3, null)];
    const plain = planMapBundles({ classes: [h20], reserve: { kind: "COUNT", value: 1 }, entries });
    const plan = planMapBundles({ classes: [h20], reserve: { kind: "COUNT", value: 1 }, entries: entries.map(entry => entry.id === "e2" ? { ...entry, layout: a3 } : entry) });
    expect(plan.groups.map(group => [group.layout?.name ?? "", group.items.map(item => item.kind === "RUNNER" ? item.entryId : ""), group.reserveCount, group.printCount]))
      .toEqual([["", ["e1", "e3"], 1, 3], ["A3 1:7 500", ["e2"], 0, 1]]);
    expect(plan.rows).toEqual(plain.rows);
  });
});


/** Ägaren 2026-11-30: reserven per klass i gafflade klasser, i de varianter som de nästa efteranmälda får. */
describe("reserv per gafflad klass", () => {
  // Fyra gafflingar med två val var: 16 varianter (A/B, C/D, E/F, G/H).
  const forks = [[[41, 42], [43, 44]], [[51], [52]], [[61, 62], [63]], [[71], [72, 73]]] as const;
  const variants = forks.reduce<{ code: string; controlCodes: number[] }[]>((list, choices, point) => list.flatMap(variant =>
    choices.map((choice, index) => ({ code: variant.code + "ABCDEFGH"[point * 2 + index]!, controlCodes: [...variant.controlCodes, ...choice, 90 + point] }))),
  [{ code: "", controlCodes: [31] }]);
  const codes = variants.map(variant => variant.code);
  const forked = (id: string, name: string, extra: Partial<MapBundleClassInput> = {}): MapBundleClassInput => ({ id, name, courseVersionId: "v-gaff",
    courseName: "Gafflad", variantCodes: codes, variants, startMode: "MASS", vacancies: [], ...extra });
  const tenRunners = (classId: string) => {
    const used: string[] = [];
    return Array.from({ length: 10 }, (_, index) => {
      const code = leastUsedCourseVariant(codes, used, variants)!;
      used.push(code);
      return runner(`${classId}-${index}`, `Löpare ${index}`, classId, 0, code);
    });
  };
  /** Efteranmälan som servern gör den (`leastUsedVariantForClass`): en i taget i klassen. */
  const lateEntries = (classEntries: readonly MapBundleEntryInput[], count: number) => {
    const used = classEntries.map(entry => entry.variantCode);
    return Array.from({ length: count }, () => { const code = leastUsedCourseVariant(codes, used, variants)!; used.push(code); return code; });
  };

  it("16 varianter och 10 löpare: reserven i procent är minst en och står på varianten som nästa efteranmälda får", () => {
    expect(codes).toHaveLength(16);
    const runners = tenRunners("c-h21");
    const plan = planMapBundles({ classes: [forked("c-h21", "H21")], entries: runners, reserve: { kind: "PERCENT", value: 10 } });
    expect(plan.classReserves).toEqual([{ classId: "c-h21", variantCodes: lateEntries(runners, 1) }]);
    // Bara den varianten har en reserv; förut fick sex varianter utan löpare ingen karta och nästa efteranmälda en av dem.
    const withReserve = plan.groups.filter(group => group.reserveCount > 0);
    expect(withReserve.map(group => [group.variantCode, group.reserveCount])).toEqual([[lateEntries(runners, 1)[0], 1]]);
    expect(plan.groups.find(group => group.variantCode === lateEntries(runners, 1)[0])!.runnerCount).toBe(0);
  });

  it("antal per klass: två efteranmälda i rad får de två reservvarianterna i ordning", () => {
    const runners = tenRunners("c-h21");
    const plan = planMapBundles({ classes: [forked("c-h21", "H21")], entries: runners, reserve: { kind: "COUNT", value: 2 } });
    const printed = plan.classReserves[0]!.variantCodes;
    expect(printed).toHaveLength(2);
    expect(printed).toEqual(lateEntries(runners, 2));
    expect(plan.groups.reduce((sum, group) => sum + group.reserveCount, 0)).toBe(2);
    expect(nextCourseVariants(codes, runners.map(entry => entry.variantCode), 2, variants)).toEqual(printed);
  });

  it("lediga tider (minutstart) får efteranmälans varianter med gafflingspunkternas avgörande, och reserverna följer efter", () => {
    const runners = tenRunners("c-h21").map((entry, index) => ({ ...entry, startTime: at(index) }));
    const plan = planMapBundles({ classes: [forked("c-h21", "H21", { startMode: "MINUTE", vacancies: [at(12), at(11)] })], entries: runners,
      reserve: { kind: "COUNT", value: 2 } });
    const next = lateEntries(runners, 4);
    expect(plan.rows.filter(row => row.entryId === null).map(row => [row.startTime, row.variantCode])).toEqual([[at(11), next[0]], [at(12), next[1]]]);
    expect(plan.classReserves[0]!.variantCodes).toEqual(next.slice(2));
  });

  it("klasser som delar bana: reserven räknas per klass (som efteranmälan) och läggs ihop per variant", () => {
    const h21 = tenRunners("c-h21");
    const d21 = tenRunners("c-d21").slice(0, 3);
    const plan = planMapBundles({ classes: [forked("c-h21", "H21"), forked("c-d21", "D21")], entries: [...h21, ...d21],
      reserve: { kind: "COUNT", value: 2 } });
    expect(plan.classReserves).toEqual([{ classId: "c-d21", variantCodes: lateEntries(d21, 2) }, { classId: "c-h21", variantCodes: lateEntries(h21, 2) }]);
    const expected = new Map<string, number>();
    for (const code of [...lateEntries(d21, 2), ...lateEntries(h21, 2)]) expected.set(code, (expected.get(code) ?? 0) + 1);
    expect(new Map(plan.groups.filter(group => group.reserveCount > 0).map(group => [group.variantCode!, group.reserveCount]))).toEqual(expected);
    // Samma räkning som banläggningen använder.
    const counts = mapCountsByVariant(plan.classReserves.map(row => ({ classId: row.classId, variantCodes: codes, reserveVariants: row.variantCodes })),
      plan.rows, { kind: "COUNT", value: 2 });
    for (const group of plan.groups) expect(counts.get(group.variantCode!)).toEqual({ maps: group.items.length, reserves: group.reserveCount });
  });

  it("procent: tom klass får en reserv, 0 % ingen; ogafflad bana som förut", () => {
    expect(classReserveCount(0, { kind: "PERCENT", value: 10 })).toBe(1);
    expect(classReserveCount(0, { kind: "PERCENT", value: 0 })).toBe(0);
    expect(classReserveCount(23, { kind: "PERCENT", value: 10 })).toBe(3);
    expect(classReserveCount(23, { kind: "COUNT", value: 2 })).toBe(2);
    const plan = planMapBundles({ classes: [forked("c-h21", "H21"), d21], entries: [], reserve: { kind: "PERCENT", value: 10 } });
    expect(plan.classReserves).toEqual([{ classId: "c-h21", variantCodes: [codes[0]] }]);
    expect(plan.groups.find(group => group.courseName === "Kort")).toBeUndefined();
  });
});
