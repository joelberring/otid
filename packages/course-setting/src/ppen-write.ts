/**
 * Skriver dokumentet som .ppen i Purple Pens form (EventDB.cs, BSD, Peter Golde). Det som lästes in och inte ändrats
 * skrivs tillbaka likadant; råa element skrivs i samma ordning som de lästes.
 */
import {
  MAP_STANDARDS, ROOT, sortAttributes, sortChildren, decodeCircleGaps, decodeOldCircleGaps, encodeCircleGaps, formatFloat32, formatNumber, fromRaw,
  invertRecord, nextId, toRaw, CONTROL_KINDS, FLAGGING_KINDS, LABEL_KINDS
} from "./ppen-common";
import { specialCourses } from "./ppen-read";
import { buildSpecialElement, fieldsOf, readSpecialFields, sameFields, withPartPrintAreas, withPrintArea } from "./ppen-special";
import type { CircleGap, ControlPoint, Course, CourseControl, CourseSettingDocument, Leg, RawXml, SpecialObject } from "./types";
import { attr, childElements, el, serializeXml, textOf, type XmlElement, type XmlNode } from "./xml";
import { trainingElement } from "./training-ppen";
import { variantsElement } from "./variants-ppen";
import { lettersElement } from "./letters-ppen";
import { toOriginalMap } from "./map-rotation";
import { rotationElement } from "./rotation-ppen";

const CONTROL_KIND_TEXT = invertRecord(CONTROL_KINDS);
const LABEL_KIND_TEXT = invertRecord(LABEL_KINDS);
const FLAGGING_TEXT = invertRecord(FLAGGING_KINDS);
const MAP_STANDARD_TEXT: Record<string, string> = { ISOM2017: "2017", ISSPROM2019: "Spr2019" };

type Attr = [string, string | undefined];

/** Elementet med de tolkade attributen och stubbens övriga, i Purple Pens ordning (okända sist, i sin ordning). */
function merge(name: string, stubElement: XmlElement | undefined, attrs: readonly Attr[], children: XmlNode[] = []): XmlElement {
  const defined = attrs.filter((entry): entry is [string, string] => entry[1] !== undefined);
  const out: [string, string][] = defined.filter(([key]) => !stubElement?.attrs.some(([k]) => k === key));
  for (const [key, value] of stubElement?.attrs ?? []) {
    const own = attrs.find(([k]) => k === key)?.[1];
    out.push([key, own ?? value]);
  }
  return el(name, sortAttributes(name, out), children.length > 0 ? children : stubElement?.children ?? []);
}

/**
 * Barnen till ett objekt i Purple Pens ordning: de tolkade elementen och de råa, där stubbarna slås ihop med modellens
 * värden. `parts` ger elementet för ett namn (med stubbe eller utan); `null` = skrivs inte.
 */
function children(
  self: string, raws: readonly RawXml[] | undefined, canonical: readonly XmlElement[],
  parts: Readonly<Record<string, (stubElement: XmlElement | undefined) => XmlElement | null>>
): { attrs: [string, string][]; children: XmlElement[] } {
  const parsed = (raws ?? []).map(fromRaw);
  const selfStub = parsed.find(element => element.name === self);
  const stubs = new Map<string, XmlElement>();
  for (const element of parsed) if (element.name in parts && !stubs.has(element.name)) stubs.set(element.name, element);
  const out: XmlElement[] = [...canonical];
  for (const name of Object.keys(parts)) {
    if (stubs.has(name)) continue;
    const built = parts[name]!(undefined);
    if (built) out.push(built);
  }
  for (const element of parsed) {
    if (element === selfStub) continue;
    if (stubs.get(element.name) === element) {
      const built = parts[element.name]!(element);
      if (built) out.push(built);
    } else {
      out.push(element);
    }
  }
  return { attrs: selfStub?.attrs ?? [], children: sortChildren(self, out) };
}

const num = (value: number | undefined) => value === undefined ? undefined : formatNumber(value);

/** `<all-controls print-scale>` som modellen har den (orörd om den är densamma). */
function withAllControlsScale(raws: RawXml[], scale: number | undefined): RawXml[] {
  const index = raws.findIndex(raw => raw.xml.startsWith("<all-controls"));
  const old = index >= 0 ? fromRaw(raws[index]!) : undefined;
  const current = old ? Number(attr(old, "print-scale")) : NaN;
  if (scale === undefined ? !(current > 0) : current === scale) return raws;
  const attrs = (old?.attrs ?? []).filter(([name]) => name !== "print-scale");
  const next = el("all-controls", scale === undefined ? attrs : [["print-scale", formatNumber(scale)], ...attrs], old?.children ?? []);
  const list = [...raws];
  if (index >= 0) list[index] = toRaw(next); else list.push(toRaw(next));
  return list;
}

function eventElement(document: CourseSettingDocument): XmlElement {
  const event = document.event;
  const keep = (stubElement: XmlElement | undefined, name: string, map: Readonly<Record<string, string>>, value: string, text: string) => {
    const old = stubElement ? attr(stubElement, name) : undefined;
    return old !== undefined && map[old] === value ? old : text;
  };
  const parts = {
    map: (s: XmlElement | undefined) => merge("map", s, s ? [["scale", num(event.mapScale)]] : [["kind", "none"], ["scale", num(event.mapScale)]]),
    standards: (s: XmlElement | undefined) => {
      if (!s && event.overprintStandard === "ISOM2017" && event.descriptionStandard === "2004") return null;
      return merge("standards", s, [
        ["map", keep(s, "map", MAP_STANDARDS, event.overprintStandard, MAP_STANDARD_TEXT[event.overprintStandard]!)],
        ["description", keep(s, "description", { "2004": "2004", "2018": "2018" }, event.descriptionStandard, event.descriptionStandard)]
      ]);
    },
    descriptions: (s: XmlElement | undefined) => {
      if (event.descriptionLanguage === undefined) return s ? merge("descriptions", s, []) : null;
      return merge("descriptions", s, [["lang", event.descriptionLanguage]]);
    },
    numbering: (s: XmlElement | undefined) => {
      if (!s && event.numbering.start === 31 && event.numbering.disallowInvertible) return null;
      return merge("numbering", s, [["start", String(event.numbering.start)], ["disallow-invertible", String(event.numbering.disallowInvertible)]]);
    }
  };
  const raws = withAllControlsScale(withPrintArea(event.raw, event.printArea), event.allControlsPrintScale);
  const { attrs, children: kids } = children("event", raws, [el("title", [], event.title === "" ? [] : [event.title])], parts);
  return el("event", attrs.length > 0 ? attrs : [["id", "1"]], kids);
}

function controlElement(control: ControlPoint): XmlElement {
  const canonical: XmlElement[] = [];
  if (control.code !== undefined) canonical.push(el("code", [], control.code === "" ? [] : [control.code]));
  for (const box of control.descriptions) {
    canonical.push(merge("description", undefined, [["box", box.box], ["iof-2004-ref", box.ref]], box.text ? [box.text] : []));
  }
  canonical.push(...circleGapElements(control));
  canonical.push(...textLineElements(control));
  const parts = {
    location: (s: XmlElement | undefined) => merge("location", s, [["x", num(control.at.x)], ["y", num(control.at.y)]])
  };
  const { attrs, children: kids } = children("control", control.raw, canonical, parts);
  return merge("control", el("control", attrs), [
    ["id", control.id], ["kind", CONTROL_KIND_TEXT[control.kind]], ["orientation", num(control.orientation)]
  ], kids);
}

/** Textraderna före och efter i beskrivningen, i Purple Pens ordning (före, efter). */
function textLineElements(item: Pick<ControlPoint, "descriptionTextBefore" | "descriptionTextAfter">): XmlElement[] {
  const out: XmlElement[] = [];
  if (item.descriptionTextBefore) out.push(el("description-text-line", [["location", "before"]], [item.descriptionTextBefore]));
  if (item.descriptionTextAfter) out.push(el("description-text-line", [["location", "after"]], [item.descriptionTextAfter]));
  return out;
}

/** Avbrotten för skalor där de råa elementen (orörda från filen eller från SET_CIRCLE_GAPS) inte redan ger samma avbrott. */
function circleGapElements(control: ControlPoint): XmlElement[] {
  const byScale = new Map<number | null, CircleGap[]>();
  for (const gap of control.circleGaps ?? []) byScale.set(gap.scale, [...(byScale.get(gap.scale) ?? []), gap]);
  const written = new Map<number | null, string[]>();
  const add = (scale: number | null, text: string) => written.set(scale, [...(written.get(scale) ?? []), text]);
  for (const element of (control.raw ?? []).map(fromRaw)) {
    if (element.name === "control" && attr(element, "gaps")) add(null, attr(element, "gaps")!);
    if (element.name !== "gaps" && element.name !== "circle-gaps") continue;
    const scale = Number(attr(element, "scale") ?? "0");
    add(scale === 0 ? null : scale, textOf(element).trim());
  }
  const out: XmlElement[] = [];
  for (const [scale, gaps] of byScale) {
    const same = (written.get(scale) ?? []).some(text => {
      const decoded = text.includes(":") ? decodeCircleGaps(text, scale) : decodeOldCircleGaps(text, scale);
      return decoded !== null && JSON.stringify(decoded) === JSON.stringify(gaps);
    });
    if (!same) out.push(el("circle-gaps", [["scale", String(scale ?? 0)]], [encodeCircleGaps(gaps)]));
  }
  return out;
}

/** Kortaste text för numrets förskjutning som ger exakt samma läge när filen läses igen. */
function delta(at: number, numberAt: number): string {
  const value = numberAt - at;
  for (let digits = 1; digits <= 17; digits++) {
    const candidate = Number(value.toPrecision(digits));
    if (at + candidate === numberAt) return formatNumber(candidate);
  }
  return formatFloat32(value);
}

function courseElement(course: Course, mapScale: number): XmlElement {
  const defaultLabel = course.kind === "SCORE" ? "CODE" : "SEQUENCE";
  const parts = {
    name: (s: XmlElement | undefined) => merge("name", s ? el("name", s.attrs) : undefined, [], course.name === "" ? [] : [course.name]),
    labels: (s: XmlElement | undefined) => !s && course.labelKind === defaultLabel ? null
      : merge("labels", s, [["label-kind", s && attr(s, "label-kind") !== undefined && course.labelKind === "SEQUENCE" ? undefined : LABEL_KIND_TEXT[course.labelKind]]]),
    first: (s: XmlElement | undefined) => course.first === undefined ? null : merge("first", s, [["course-control", course.first]]),
    // Alltid `<options>` (Purple Pen kräver print-scale): utan banans egen skala kartans, så att Purple Pen inte läser banan
    // i 1:15 000; stigningen, längden och resten av elementet (score-column …) följer med (förut tappades hela elementet).
    options: (s: XmlElement | undefined) => merge("options", s, [
      ["print-scale", num(course.printScale ?? mapScale)], ["climb", num(course.climbMeters)], ["course-length", num(course.lengthOverrideMeters)]
    ]),
    relay: (s: XmlElement | undefined) => !course.relay ? null
      : merge("relay", s, [["teams", String(course.relay.teams)], ["legs", String(course.relay.legs)]])
  };
  const canonical: XmlElement[] = [];
  if (course.secondaryTitle !== undefined) canonical.push(el("secondary-title", [], course.secondaryTitle === "" ? [] : [course.secondaryTitle]));
  for (const [leg, branches] of Object.entries(course.relay?.fixedBranches ?? {})) {
    for (const branch of branches) canonical.push(el("relay-branch", [["branch", branch], ["leg", leg]]));
  }
  const { attrs, children: kids } = children("course", withPartPrintAreas(withPrintArea(course.raw, course.printArea), course.partPrintAreas), canonical, parts);
  return merge("course", el("course", attrs), [
    ["id", course.id], ["kind", course.kind === "SCORE" ? "score" : "normal"], ["order", String(course.order)]
  ], kids);
}

function courseControlElement(cc: CourseControl, control: ControlPoint | undefined): XmlElement {
  const canonical: XmlElement[] = [];
  for (const branch of cc.split?.branches ?? []) canonical.push(el("variation", [["course-control", branch]]));
  canonical.push(...textLineElements(cc));
  const parts = {
    next: (s: XmlElement | undefined) => cc.next === undefined ? null : merge("next", s, [["course-control", cc.next]]),
    "number-location": (s: XmlElement | undefined) => {
      if (!cc.numberAt || !control) return null;
      return merge("number-location", s, [
        ["x", delta(control.at.x, cc.numberAt.x)], ["y", delta(control.at.y, cc.numberAt.y)]
      ]);
    }
  };
  const { attrs, children: ordered } = children("course-control", cc.raw, canonical, parts);
  return merge("course-control", el("course-control", attrs), [
    ["id", cc.id], ["control", cc.control],
    ["variation", cc.split ? (cc.split.kind === "LOOP" ? "loop" : "fork") : undefined],
    ["variation-end", cc.split?.end],
    ["points", cc.points === undefined || cc.points === 0 ? undefined : String(cc.points)],
    // Purple Pen kräver map-exchange på ett eget kartbyte (CourseControl.Validate).
    ["map-exchange", control?.kind === "MAP_EXCHANGE" ? "true" : undefined]
  ], ordered);
}

function legElement(leg: Leg, id: string): XmlElement {
  const canonical: XmlElement[] = [];
  if (leg.bends.length > 0) canonical.push(el("bends", [], leg.bends.map(p => el("location", [["x", formatNumber(p.x)], ["y", formatNumber(p.y)]]))));
  if (leg.gaps.length > 0) {
    canonical.push(el("gaps", [], leg.gaps.map(g => el("gap", [["start", formatNumber(g.start)], ["length", formatNumber(g.length)]]))));
  }
  const parts = {
    flagging: (s: XmlElement | undefined) => {
      if (leg.flagging === undefined) return null;
      const at = leg.flagging === "BEGINNING" || leg.flagging === "END" || leg.flagging === "MIDDLE" ? leg.flaggingAt : undefined;
      return merge("flagging", s, [["kind", FLAGGING_TEXT[leg.flagging]], ["x", num(at?.x)], ["y", num(at?.y)]]);
    }
  };
  const { attrs, children: ordered } = children("leg", leg.raw, canonical, parts);
  return merge("leg", el("leg", attrs.length > 0 ? attrs : [["id", id]]), [["start-control", leg.from], ["end-control", leg.to]], ordered);
}

/** Specialobjektet orört, med nya punkter och banor om de ändrats, eller omskrivet om de tolkade fälten ändrats. */
function specialElement(special: SpecialObject): XmlElement {
  const element = fromRaw(special.raw);
  if (!sameFields(readSpecialFields(element, special.kind), fieldsOf(special)) || attr(element, "kind") !== special.kind) {
    return buildSpecialElement(special, element);
  }
  const points = childElements(element).filter(child => child.name === "location")
    .map(child => ({ x: Number(attr(child, "x")), y: Number(attr(child, "y")) }));
  const samePoints = JSON.stringify(points) === JSON.stringify(special.points);
  const sameCourses = JSON.stringify(specialCourses(element)) === JSON.stringify(special.courses);
  if (samePoints && sameCourses) return element;
  const kids: XmlNode[] = [];
  let pointsWritten = false;
  for (const child of element.children) {
    if (typeof child !== "string" && child.name === "location") {
      if (!pointsWritten) kids.push(...special.points.map(p => el("location", [["x", formatNumber(p.x)], ["y", formatNumber(p.y)]])));
      pointsWritten = true;
    } else if (typeof child !== "string" && child.name === "courses") {
      kids.push(special.courses.length === 0 ? el("courses", [["all", "true"]])
        : el("courses", [], special.courses.map(id => childElements(child).find(c => attr(c, "course") === id) ?? el("course", [["course", id]]))));
    } else {
      kids.push(child);
    }
  }
  return el(element.name, element.attrs, kids);
}

/** Hela filen. */
export function writePpenDocument(rotated: CourseSettingDocument): string {
  // ADR-0223 del 3: lägena i originalkartans mm (filen ska passa med kartfilen i Purple Pen); vridningen i eget element sist.
  const document = toOriginalMap(rotated);
  const raws = document.raw.map(fromRaw);
  const rootStub = raws.find(element => element.name === ROOT);
  const kids: XmlElement[] = [eventElement(document)];
  for (const control of Object.values(document.controls)) kids.push(controlElement(control));
  for (const course of document.courses) kids.push(courseElement(course, document.event.mapScale));
  for (const cc of Object.values(document.courseControls)) kids.push(courseControlElement(cc, document.controls[cc.control]));
  const legId = (leg: Leg) => {
    const own = leg.raw?.map(fromRaw).find(e => e.name === "leg");
    return own ? attr(own, "id") : undefined;
  };
  const taken = Object.values(document.legs).map(legId).filter((id): id is string => id !== undefined);
  for (const leg of Object.values(document.legs)) {
    const id = legId(leg);
    if (id !== undefined) kids.push(legElement(leg, id));
    else {
      const fresh = nextId(taken);
      taken.push(fresh);
      kids.push(legElement(leg, fresh));
    }
  }
  for (const special of document.specialObjects) kids.push(specialElement(special));
  for (const element of raws) if (element !== rootStub) kids.push(element);
  // Träningsläget sist, i O-Tid:s namnrymd (ADR-0192 beslut 10).
  const training = trainingElement(document);
  if (training) kids.push(training);
  // Bortvalda varianter (ADR-0198), också i O-Tid:s namnrymd.
  const variants = variantsElement(document);
  if (variants) kids.push(variants);
  // Grenarnas bokstäver (ADR-0175, tillägg 2026-11-12 c), också i O-Tid:s namnrymd.
  const letters = lettersElement(document);
  if (letters) kids.push(letters);
  const rotation = rotationElement(rotated.event.mapRotation);
  if (rotation) kids.push(rotation);
  return `${serializeXml(el(ROOT, rootStub?.attrs ?? [], kids), "")}\n`;
}
