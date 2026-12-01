import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { schema } from "@o-tid/database";
import type { RaceCourseControls } from "@o-tid/course-setting";
import { loadCourseVersionVariants } from "./course-variants";
import type { DbExecutor } from "./snapshot";

/**
 * Ägaren 2026-12-01: tävlingens kontrollföljder per bana och variant, för jämförelsen med banläggningen innan kartor skrivs
 * ut (`raceVariantDifferences`). Banversionerna som klasserna och stafettsträckorna använder (det som avläsningen bedömer
 * mot); en bana utan klasser ger sin senaste version. En gafflad version ger en rad per variant, en ogafflad en rad med
 * banans kontroller.
 */
export async function loadRaceCourseControls(tx: DbExecutor, raceId: string): Promise<RaceCourseControls[]> {
  const courses = await tx.select({ id: schema.courses.id, name: schema.courses.name }).from(schema.courses).where(eq(schema.courses.raceId, raceId));
  if (courses.length === 0) return [];
  const used = await tx.selectDistinct({ id: schema.classes.courseVersionId }).from(schema.classes).where(eq(schema.classes.raceId, raceId));
  const legs = await tx.selectDistinct({ id: schema.relayLegs.courseVersionId }).from(schema.relayLegs)
    .where(and(eq(schema.relayLegs.raceId, raceId), isNotNull(schema.relayLegs.courseVersionId)));
  const versions = await tx.select({ id: schema.courseVersions.id, courseId: schema.courseVersions.courseId }).from(schema.courseVersions)
    .where(inArray(schema.courseVersions.courseId, courses.map(row => row.id))).orderBy(asc(schema.courseVersions.courseId), desc(schema.courseVersions.version));
  const usedIds = new Set([...used, ...legs].flatMap(row => row.id ? [row.id] : []));
  const chosen: { id: string; name: string }[] = [];
  for (const course of courses) {
    const own = versions.filter(row => row.courseId === course.id);
    const picked = own.filter(row => usedIds.has(row.id));
    for (const version of picked.length > 0 ? picked : own.slice(0, 1)) chosen.push({ id: version.id, name: course.name });
  }
  if (chosen.length === 0) return [];
  const variants = await loadCourseVersionVariants(tx, chosen.map(row => row.id));
  const plain = chosen.filter(row => !variants.has(row.id));
  const controls = plain.length === 0 ? [] : await tx.select({ versionId: schema.courseControls.courseVersionId, code: schema.controls.code })
    .from(schema.courseControls).innerJoin(schema.controls, eq(schema.controls.id, schema.courseControls.controlId))
    .where(inArray(schema.courseControls.courseVersionId, plain.map(row => row.id)))
    .orderBy(asc(schema.courseControls.courseVersionId), asc(schema.courseControls.sequence));
  return chosen.flatMap((version): RaceCourseControls[] => {
    const list = variants.get(version.id);
    if (list) return list.map(variant => ({ courseName: version.name, variantCode: variant.code, controlCodes: [...variant.controlCodes] }));
    return [{ courseName: version.name, variantCode: null, controlCodes: controls.filter(row => row.versionId === version.id).map(row => row.code) }];
  });
}
