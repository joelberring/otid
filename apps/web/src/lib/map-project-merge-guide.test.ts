import { describe, expect, it } from "vitest";
import { EMPTY_MERGE, mergeState, readMergeMemory, revisedOnOf, writeMergeMemory, type MergeMemory } from "./map-project-merge-guide";

const placed = (fileName: string, year?: number) => ({ fileName, year, objects: 100, at: "2026-12-03T08:00:00.000Z" });

describe("guiden Slå ihop kartor", () => {
  it("börjar i målet när kartan inte har sprintnormen och går vidare till etapperna", () => {
    expect(mergeState({ sprintNorm: false, areaIds: [], memory: EMPTY_MERGE }).step).toBe("target");
    const state = mergeState({ sprintNorm: true, areaIds: ["a"], memory: EMPTY_MERGE });
    expect(state.step).toBe("stages");
    expect(state.marks.target).toBe("done");
    expect(state.marks.stages).toBe("current");
    expect(state.marks.load).toBe("todo");
  });

  it("står kvar på inläsningen tills varje etapp har en karta eller är en lucka", () => {
    const areaIds = ["alvsjo", "langbro", "fruangen", "lucka"];
    let memory: MergeMemory = { ...EMPTY_MERGE, placed: { alvsjo: placed("Alvsjo-2019.omap", 2019) } };
    let state = mergeState({ sprintNorm: true, areaIds, memory });
    expect(state.step).toBe("load");
    expect(state.unplaced).toEqual(["langbro", "fruangen", "lucka"]);
    memory = { ...memory, placed: { ...memory.placed, langbro: placed("Langbro.ocd", 2023), fruangen: placed("Fruangen.ocd") }, gaps: ["lucka"] };
    state = mergeState({ sprintNorm: true, areaIds, memory });
    expect(state.unplaced).toEqual([]);
    expect(state.step).toBe("seams");
    // Luckorna är inte klara bara för att de är markerade: de ska ritas.
    expect(state.marks.gaps).toBe("todo");
  });

  it("hoppar över skarvarna när bara en karta lagts in, och är klar när stegen markerats", () => {
    const areaIds = ["a", "b"];
    let memory: MergeMemory = { ...EMPTY_MERGE, placed: { a: placed("A.omap") }, gaps: ["b"] };
    expect(mergeState({ sprintNorm: true, areaIds, memory }).marks.seams).toBe("done");
    memory = { ...memory, done: ["height", "gaps", "norm", "review"] };
    const state = mergeState({ sprintNorm: true, areaIds, memory });
    expect(state.finished).toBe(true);
    expect(Object.values(state.marks).every(mark => mark === "done")).toBe(true);
  });

  it("kräver fogade skarvar när två kartor lagts in", () => {
    const memory: MergeMemory = { ...EMPTY_MERGE, placed: { a: placed("A.omap"), b: placed("B.omap") } };
    expect(mergeState({ sprintNorm: true, areaIds: ["a", "b"], memory }).step).toBe("seams");
    const after = mergeState({ sprintNorm: true, areaIds: ["a", "b"], memory: { ...memory, seams: { at: "x", changes: 12 } } });
    expect(after.step).toBe("height");
    // Utan luckor är luckstegets jobb redan gjort.
    expect(after.marks.gaps).toBe("done");
  });

  it("minns per karta och tål trasigt minne", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
    const memory: MergeMemory = { placed: { a: placed("A.omap", 2021) }, gaps: ["b"], seams: { at: "x", changes: 3 }, done: ["height"] };
    writeMergeMemory("p", memory, storage);
    expect(readMergeMemory("p", storage)).toEqual(memory);
    expect(readMergeMemory("annan", storage)).toEqual(EMPTY_MERGE);
    store.set("otid-merge-guide:p", "{inte json");
    expect(readMergeMemory("p", storage)).toEqual(EMPTY_MERGE);
    store.set("otid-merge-guide:p", JSON.stringify({ placed: { a: { fileName: 1 } }, gaps: [1, "b"], done: ["height", "påhittat"] }));
    expect(readMergeMemory("p", storage)).toEqual({ placed: {}, gaps: ["b"], seams: undefined, done: ["height"] });
  });

  it("sätter revideringsdatumet till årets första dag", () => {
    expect(revisedOnOf(2019)).toBe("2019-01-01");
  });
});
