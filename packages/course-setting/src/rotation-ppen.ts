/**
 * ADR-0223 del 3: «Räta upp kartan» i .ppen. Filen ska passa med kartfilen i Purple Pen, så alla lägen skrivs i
 * originalkartans mm; vridningen står i ett eget element sist i filen i O-Tid:s namnrymd (Purple Pen hoppar över det). När
 * O-Tid läser filen igen vrids banorna tillbaka med kartan, så att vridningen följer med en sparad eller arkiverad fil.
 */
import type { MapRotation } from "@o-tid/map-file";
import { rotateDocument, validMapRotation } from "./map-rotation";
import type { CourseSettingDocument } from "./types";
import { attr, el, type XmlElement } from "./xml";

export const ROTATION_ELEMENT = "otid:map-rotation";
const ROTATION_NAMESPACE = "https://o-tid.se/ns/ppen-map-rotation/1";

/** Elementet för vridningen (undefined utan vridning). */
export function rotationElement(rotation: MapRotation | undefined): XmlElement | undefined {
  if (!rotation || rotation.degrees === 0) return undefined;
  return el(ROTATION_ELEMENT, [["xmlns:otid", ROTATION_NAMESPACE], ["schema-version", "1"], ["degrees", String(rotation.degrees)],
    ["pivot-x", String(rotation.pivot.x)], ["pivot-y", String(rotation.pivot.y)]], []);
}

/** Dokumentet (i originalkartans mm) vridet med elementets vridning; kastar om elementet har fel form. */
export function readRotationElement(element: XmlElement, document: CourseSettingDocument): CourseSettingDocument {
  if (attr(element, "schema-version") !== "1") throw new Error("okänd version av kartans vridning");
  const rotation = validMapRotation({ degrees: Number(attr(element, "degrees")), pivot: { x: Number(attr(element, "pivot-x")), y: Number(attr(element, "pivot-y")) } });
  return rotation ? rotateDocument(document, undefined, rotation) : document;
}
