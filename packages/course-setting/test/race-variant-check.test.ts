import { describe, expect, it } from "vitest";
import {
  applyEdit, courseVariants, raceVariantDifference, raceVariantDifferenceMessage, raceVariantDifferences, type CourseSettingDocument,
  type RaceCourseControls
} from "../src";
import { lineCourse } from "./build";

/**
 * Ägaren 2026-12-01: kartan ska ha samma kontroller som tävlingen bedömer löparen mot. Nattbanan (bana "A"):
 * S 31 [A:41 | B:42] 32 [C:61 | D:63 | E:64] 33 M.
 */
function night() {
  const { b, course, controls } = lineCourse(3);
  const [c31, c50] = controls;
  const at31 = b.cc(course, c31!), at50 = b.cc(course, c50!);
  b.edit({ type: "ADD_SPLIT", course, at: at31, kind: "FORK", branches: 2 });
  const first = b.document.courseControls[at31]!.split!.branches;
  b.insert(course, b.control("NORMAL", 10, 10, "41"), first[0]);
  b.insert(course, b.control("NORMAL", 10, -10, "42"), first[1]);
  b.edit({ type: "ADD_SPLIT", course, at: at50, kind: "FORK", branches: 3 });
  const second = b.document.courseControls[at50]!.split!.branches;
  b.insert(course, b.control("NORMAL", 30, 10, "61"), second[0]);
  b.insert(course, b.control("NORMAL", 30, 0, "63"), second[1]);
  b.insert(course, b.control("NORMAL", 30, -10, "64"), second[2]);
  return { b, course, second };
}

const AT = "2026-12-01T10:00:00Z";
const edit = (document: CourseSettingDocument, change: Parameters<typeof applyEdit>[1]) => applyEdit(document, change).document;
/** Tävlingen som «Överför» ger den (kontrollkoderna per variant). */
const transferred = (document: CourseSettingDocument, course: string): RaceCourseControls[] => courseVariants(document, course)
  .map(variant => ({ courseName: "A", variantCode: variant.code === "" ? null : variant.code, controlCodes: variant.controlCodes.map(Number) }));

describe("banläggningens variant mot tävlingens", () => {
  it("samma kontroller: inget problem", () => {
    const { b, course } = night();
    const race = transferred(b.document, course);
    expect(raceVariantDifferences(b.document, race, courseVariants(b.document, course).map(variant => ({ course, variant: variant.code })))).toEqual([]);
  });

  it("«Ordna nycklarna» utan «Överför»: samma kod har andra kontroller", () => {
    const { b, course, second } = night();
    // Låst: D tas bort (grenarna C, E), förs över; sedan ordnas nycklarna (E blir D) utan ny överföring.
    const locked = edit(b.document, { type: "SET_FORK_LETTER_LOCK", course, locked: true, reason: "MANUAL", at: AT });
    const removed = edit(locked, { type: "REMOVE_COURSE_CONTROL", course, courseControl: second[1]! });
    const race = transferred(removed, course);
    expect(race.map(row => row.variantCode)).toEqual(["AC", "AE", "BC", "BE"]);
    const renumbered = edit(removed, { type: "RENUMBER_FORK_LETTERS", course });
    expect(raceVariantDifference(renumbered, race, course, "AD")).toEqual({ courseName: "A", variantCode: "AD" });
    expect(raceVariantDifference(renumbered, race, course, "AC")).toBeUndefined();
  });

  it("en gren tas bort: gamla AD är nu den förra AE", () => {
    const { b, course, second } = night();
    const race = transferred(b.document, course);
    const removed = edit(b.document, { type: "REMOVE_COURSE_CONTROL", course, courseControl: second[1]! });
    expect(raceVariantDifference(removed, race, course, "AD")).toEqual({ courseName: "A", variantCode: "AD" });
    expect(raceVariantDifference(removed, race, course, "AC")).toBeUndefined();
  });

  it("tävlingens gafflingsredigerare ändrade en variant", () => {
    const { b, course } = night();
    const race = transferred(b.document, course).map(row => row.variantCode === "BD" ? { ...row, controlCodes: [31, 42, 32, 65, 33] } : row);
    expect(raceVariantDifferences(b.document, race, [{ course, variant: "AD" }, { course, variant: "BD" }, { course, variant: "BD" }]))
      .toEqual([{ courseName: "A", variantCode: "BD" }]);
  });

  it("en bortvald variant och en bana som inte förts över jämförs inte", () => {
    const { b, course } = night();
    const be = courseVariants(b.document, course).find(variant => variant.code === "BE")!;
    const excluded = edit(b.document, { type: "UPDATE_COURSE", course, changes: { excludedVariants: [{ code: "BE", controls: [...be.controlCodes] }] } });
    expect(raceVariantDifference(excluded, transferred(excluded, course), course, "BE")).toBeUndefined();
    expect(raceVariantDifference(b.document, [], course, "AD")).toBeUndefined();
  });

  it("ogafflad bana: kontrollföljden jämförs", () => {
    const { b, course } = lineCourse(3);
    const race = transferred(b.document, course);
    expect(race[0]!.variantCode).toBeNull();
    expect(raceVariantDifference(b.document, race, course, undefined)).toBeUndefined();
    const changed = [{ ...race[0]!, controlCodes: [...race[0]!.controlCodes].reverse() }];
    const found = raceVariantDifference(b.document, changed, course, undefined);
    expect(found).toEqual({ courseName: "A", variantCode: null });
    expect(raceVariantDifferenceMessage(found!)).toContain("Överför");
  });
});
