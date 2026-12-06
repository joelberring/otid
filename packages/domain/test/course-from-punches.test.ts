import { describe, expect, it } from "vitest";
import {
  courseCodesFromPunches, evaluateCardReadout, freeName, proposedClassName, proposedCourseName, rankClassesByCourseFit,
  withCourseFromPunches, type EvaluationReadout, type RaceSnapshot
} from "../src";

/** «Ny bana från stämplingarna» (PLAN.md steg 29 punkt 5, ägaren 2026-12-06). */
const race = "00000000-0000-4000-8000-000000000001";
const at = (minute: number) => new Date(Date.parse("2026-12-10T18:00:00Z") + minute * 60_000).toISOString();
const readout = (codes: readonly number[], extra: Partial<EvaluationReadout> = {}): EvaluationReadout => ({
  cardNumber: "8001234", startPunchedAt: at(0), finishPunchedAt: at(codes.length + 1), readAt: at(codes.length + 2),
  punches: codes.map((code, index) => ({ code, punchedAt: at(index + 1) })), ...extra
});
const empty: RaceSnapshot = {
  race: { id: race, eventId: "event", name: "Lopp", raceDate: "2026-12-10", snapshotVersion: 1 },
  courses: [{ id: "c1", raceId: race, name: "Bana 1", versions: [{ id: "v1", courseId: "c1", version: 1, createdAt: at(0),
    controls: [{ id: "cc1", courseVersionId: "v1", controlId: "k31", sequence: 1, controlCode: 31 }] }] }],
  classes: [{ id: "k1", raceId: race, name: "Öppen", courseVersionId: "v1", startRule: "PUNCH" }],
  entries: [], cardAssignments: []
};

describe("förslaget ur stämplingarna", () => {
  it("koderna i stämplingsordning; dubbelstämpling i rad blir en kontroll, samma kod senare står kvar", () => {
    expect(courseCodesFromPunches(readout([31, 32, 32, 33, 31, 34, 34]), empty)).toEqual([31, 32, 33, 31, 34]);
  });

  it("start och mål är inte kontroller; stämplingar före start och efter mål räknas inte", () => {
    const value = readout([31, 32, 33], { startPunchedAt: at(1.5), finishPunchedAt: at(2.5) });
    expect(courseCodesFromPunches(value, empty)).toEqual([32]);
    expect(courseCodesFromPunches({ cardNumber: "1", punches: [{ code: 40, punchedAt: at(1) }, { code: 41, punchedAt: at(2) }] }, empty))
      .toEqual([40, 41]);
  });

  it("gamla stämplingar på en oröjd bricka räknas inte, som i bedömningen", () => {
    const withOld: EvaluationReadout = { cardNumber: "1", readAt: at(60 * 13), finishPunchedAt: at(60 * 13 - 1),
      punches: [{ code: 31, punchedAt: at(1) }, { code: 32, punchedAt: at(2) }, { code: 50, punchedAt: at(60 * 13 - 5) }] };
    expect(courseCodesFromPunches(withOld, empty)).toEqual([50]);
  });

  it("namnen: nästa lediga «Bana N» och «Öppen», «Öppen 2» …", () => {
    expect(proposedCourseName(empty)).toBe("Bana 2");
    expect(proposedCourseName({ courses: [...empty.courses, { ...empty.courses[0]!, id: "c2", name: "bana 2" }] })).toBe("Bana 3");
    expect(proposedClassName({ classes: [] })).toBe("Öppen");
    expect(proposedClassName(empty)).toBe("Öppen 2");
    expect(freeName("Öppen 2", ["Öppen", "ÖPPEN 2"])).toBe("Öppen 3");
    expect(freeName("Kort", ["Lång"])).toBe("Kort");
  });
});

describe("den nya banan i bästa-passningen", () => {
  const created = withCourseFromPunches(empty, { courseId: "c-new", courseVersionId: "v-new", classId: "k-new", courseName: "Bana 2",
    className: "Öppen 2", controlCodes: [31, 32, 33], createdAt: at(0) });

  it("nästa bricka med samma stämplingar hittar den nya banan först", () => {
    const ranked = rankClassesByCourseFit(readout([31, 32, 33]).punches, created);
    expect(ranked[0]).toMatchObject({ classId: "k-new", courseVersionId: "v-new", ok: true, missingControls: [], extraPunches: 0 });
  });

  it("en löpare i klassen bedöms mot banan", () => {
    const snapshot: RaceSnapshot = { ...created,
      entries: [{ id: "e1", raceId: race, classId: "k-new", givenName: "Anna", familyName: "Ek" }],
      cardAssignments: [{ id: "a1", raceId: race, entryId: "e1", cardNumber: "8001234", active: true }] };
    expect(evaluateCardReadout(readout([31, 32, 33]), snapshot)).toMatchObject({ status: "OK", classId: "k-new" });
    expect(evaluateCardReadout(readout([31, 33]), snapshot)).toMatchObject({ status: "MP", missingControls: [32] });
  });

  it("samma id igen ändrar inget", () => {
    expect(withCourseFromPunches(created, { courseId: "c-new", courseVersionId: "v-new", classId: "k-new", courseName: "Annat",
      className: "Annan", controlCodes: [99], createdAt: at(0) })).toBe(created);
  });
});
