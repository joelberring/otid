import { XMLParser, XMLValidator } from "fast-xml-parser";

export { serializeIofResultList } from "./export-result-list";
export {
  IofResultListSerializationError,
  type IofResultListClass,
  type IofResultListCourse,
  type IofResultListCompleteProjection,
  type IofResultListDidNotFinishPersonResult,
  type IofResultListOutOfCompetitionPersonResult,
  type IofResultListEvaluatedPersonResult,
  type IofResultListExpectedControl,
  type IofResultListFinalizationProof,
  type IofResultListManualApprovalProof,
  type IofResultListPersonResult,
  type IofResultListProjection,
  type IofResultListScore,
  type IofResultListSplit,
  type IofResultListSnapshotProjection,
  type IofResultListStatus,
  type IofResultListTeamMemberResult,
  type IofResultListTeamResult,
  type IofResultListTeamStatus
} from "./result-list-types";

export {
  IofStartListSerializationError,
  serializeIofStartList,
  type IofStartListClass,
  type IofStartListCourse,
  type IofStartListPersonStart,
  type IofStartListProjection,
  type IofStartListTeamMemberStart,
  type IofStartListTeamStart
} from "./export-start-list";

import {
  array, count, IofValidationError, record, rejectUnexpectedKeys, requireText, text, withLines, type XmlRecord
} from "./xml";
import { readCourseData, type CourseDataImport } from "./course-data";
import { isCourseDataV2, readCourseDataV2 } from "./course-data-v2";
import { readCourseLayoutXml, type CourseLayoutImport } from "./course-layout";
import { readAssignedFees, readClassFees, readServiceRequests, type IofAssignedFee, type IofFee, type IofServiceRequest } from "./fees";

export { formatAmount, type IofAssignedFee, type IofFee, type IofFeeType, type IofServiceRequest } from "./fees";

export { IofValidationError, decodeIofXml } from "./xml";
export type {
  CourseLayoutClass, CourseLayoutControl, CourseLayoutCourse, CourseLayoutCourseControl, CourseLayoutImport, CourseLayoutKind
} from "./course-layout";
/** Steg 62: variantkoden ur familjens och banans namn (banläggningens överföring gör som inläsningen). */
export { courseVariantCode } from "./course-data";
export type {
  ClassCourseImport, CourseDataImport, CourseImport, CourseVariantImport, GeoPosition, LegCourseAssignmentImport, MapPositionImport,
  PersonCourseAssignmentImport, TeamCourseAssignmentImport
} from "./course-data";

export interface EntryImport {
  readonly externalId: string;
  /** `Person.Id` (i en fil från Eventor personens id i Eventor); startlistan kan matcha på den när `EntryId` saknas. */
  readonly personExternalId?: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly organisationName?: string;
  readonly classExternalId: string;
  readonly className: string;
  readonly cardNumber?: string;
  readonly fixedStartTime?: string;
  /** Avgifterna (`AssignedFee`) och tjänsterna (`ServiceRequest`, t.ex. hyrbricka) som Eventor satt på anmälan. */
  readonly fees?: readonly IofAssignedFee[];
  readonly services?: readonly IofServiceRequest[];
}

/** Steg 48: en lagmedlem i IOF `TeamEntry` (`TeamEntryPerson` med `Leg` och `LegOrder`). */
export interface TeamMemberEntryImport {
  readonly leg: number;
  readonly legOrder: number;
  readonly givenName: string;
  readonly familyName: string;
  readonly organisationName?: string;
  readonly cardNumber?: string;
  readonly fees?: readonly IofAssignedFee[];
}

/** Steg 48: ett stafettlag i IOF EntryList. */
export interface TeamEntryImport {
  readonly externalId: string;
  readonly name: string;
  readonly organisationName?: string;
  readonly classExternalId: string;
  readonly className: string;
  readonly bibNumber?: number;
  readonly members: readonly TeamMemberEntryImport[];
  /** Lagets egna avgifter och tjänster (lagmedlemmarnas står på medlemmen). */
  readonly fees?: readonly IofAssignedFee[];
  readonly services?: readonly IofServiceRequest[];
}

/** Klassens `Fee` när filen har dem (i `Class` på anmälan). */
export interface ClassFeeImport {
  readonly classExternalId: string;
  readonly className: string;
  readonly fees: readonly IofFee[];
}

export interface EntryListImport {
  readonly kind: "EntryList";
  readonly entries: readonly EntryImport[];
  readonly teams: readonly TeamEntryImport[];
  /** Saknas i projektioner och tester från före avgifterna (2026-12-10). */
  readonly classFees?: readonly ClassFeeImport[];
  readonly warnings: readonly string[];
}

export interface StartImport {
  /** Tom när filen saknar `EntryId`; då matchas `personExternalId` (översynen 2026-11-02). */
  readonly entryExternalId: string;
  readonly personExternalId?: string;
  readonly startTime: string;
}

export interface ClassStartImport {
  readonly classExternalId: string;
  /** `Class.Name`: en klass som skapats för hand i O-Tid matchas på namnet (användartestet 2026-11-12). */
  readonly className?: string;
  readonly starts: readonly StartImport[];
}

export interface StartListImport {
  readonly kind: "StartList";
  readonly classes: readonly ClassStartImport[];
  readonly warnings: readonly string[];
}

export type IofImport = CourseDataImport | EntryListImport | StartListImport;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  processEntities: true,
  htmlEntities: true,
  trimValues: true
});

const IOF_NAMESPACE = "http://www.orienteering.org/datastandard/3.0";
/** Bricknummer som Eventor godtar: 1–9 siffror utan inledande nolla. */
export const CONTROL_CARD_PATTERN = /^[1-9][0-9]{0,8}$/;
const FORBIDDEN_DECLARATION_PATTERN = /<!\s*(?:DTD|DOCTYPE|ENTITY)\b/i;

function readEntryList(root: XmlRecord): EntryListImport {
  const issues: string[] = [];
  const warnings: string[] = [];
  const classFees = new Map<string, ClassFeeImport>();
  const noteClassFees = (classValue: XmlRecord, classExternalId: string, className: string, path: string) => {
    if (classValue.Fee === undefined || !classExternalId || classFees.has(classExternalId)) return;
    const fees = readClassFees(classValue.Fee, path, issues);
    if (fees.length > 0) classFees.set(classExternalId, { classExternalId, className, fees });
  };
  const entries: EntryImport[] = array(root.PersonEntry).map((rawEntry, index) => {
    const entry = record(rawEntry);
    rejectUnexpectedKeys(
      entry,
      ["Id", "Person", "Organisation", "ControlCard", "Score", "Class", "RaceNumber", "AssignedFee", "ServiceRequest", "StartTimeAllocationRequest", "EntryTime", "Extensions", "@_modifyTime"],
      `PersonEntry[${index}]`,
      issues
    );
    const person = record(entry.Person);
    const name = record(person.Name);
    const classValue = record(array(entry.Class)[0]);
    const organisation = record(entry.Organisation);
    const externalId = requireText(entry.Id ?? person.Id, `PersonEntry[${index}].Id`, issues);
    const givenName = requireText(name.Given, `PersonEntry[${index}].Person.Name.Given`, issues);
    const familyName = requireText(name.Family, `PersonEntry[${index}].Person.Name.Family`, issues);
    const classExternalId = requireText(classValue.Id ?? classValue.Name, `PersonEntry[${index}].Class.Id`, issues);
    const className = text(classValue.Name) || classExternalId;
    const organisationName = text(organisation.Name);
    const personExternalId = text(person.Id);
    const cardNumber = text(array(entry.ControlCard)[0]);
    // Avläsningspaketets gränser (`raceSnapshotSchema`): ett för långt namn fäller hela paketet för alla avläsningsenheter,
    // så det stoppas här med ett besked (granskningen inför tävlingskvällar 2026-12-10).
    for (const [value, max, label] of [[givenName, 160, "Given"], [familyName, 160, "Family"], [organisationName, 200, "Organisation.Name"],
      [className, 160, "Class.Name"]] as const) {
      if (value.length > max) issues.push(`PersonEntry[${index}] ${label} är längre än ${max} tecken`);
    }
    // Samma regel som Eventor och avläsningens kontrakt: 1–9 siffror utan inledande nolla (PLAN.md steg 22).
    if (cardNumber && !CONTROL_CARD_PATTERN.test(cardNumber)) {
      issues.push(`PersonEntry[${index}] ${givenName} ${familyName}: ControlCard "${cardNumber}" är inte ett giltigt bricknummer`);
    }
    const fees = readAssignedFees(entry.AssignedFee, `PersonEntry[${index}].AssignedFee`, issues);
    const services = readServiceRequests(entry.ServiceRequest, `PersonEntry[${index}].ServiceRequest`, issues);
    noteClassFees(classValue, classExternalId, className, `PersonEntry[${index}].Class.Fee`);
    return {
      externalId,
      ...(fees.length > 0 ? { fees } : {}),
      ...(services.length > 0 ? { services } : {}),
      ...(personExternalId ? { personExternalId } : {}),
      givenName,
      familyName,
      classExternalId,
      className,
      ...(organisationName ? { organisationName } : {}),
      ...(cardNumber ? { cardNumber } : {})
    };
  });
  const teams: TeamEntryImport[] = array(root.TeamEntry).map((rawTeam, index) => {
    const team = record(rawTeam);
    const path = `TeamEntry[${index}]`;
    rejectUnexpectedKeys(team, ["Id", "Name", "Organisation", "TeamEntryPerson", "Class", "Race", "AssignedFee", "ServiceRequest",
      "StartTimeAllocationRequest", "ContactInformation", "EntryTime", "BibNumber", "Extensions", "@_modifyTime"], path, issues);
    const name = requireText(team.Name, `${path}.Name`, issues);
    const externalId = text(team.Id) || name;
    const classValue = record(array(team.Class)[0]);
    const classExternalId = requireText(classValue.Id ?? classValue.Name, `${path}.Class.Id`, issues);
    const className = text(classValue.Name) || classExternalId;
    const organisationName = text(record(array(team.Organisation)[0]).Name);
    const bib = text(team.BibNumber);
    const members = array(team.TeamEntryPerson).flatMap((rawMember, memberIndex) => {
      const member = record(rawMember);
      const memberPath = `${path}.TeamEntryPerson[${memberIndex}]`;
      rejectUnexpectedKeys(member, ["Person", "Organisation", "Leg", "LegOrder", "ControlCard", "Score", "AssignedFee", "Extensions"],
        memberPath, issues);
      const person = record(member.Person);
      const personName = record(person.Name);
      const legText = text(member.Leg);
      const orderText = text(member.LegOrder) || "1";
      if (!/^[1-9][0-9]?$/.test(legText) || Number(legText) > 30) { issues.push(`${memberPath}.Leg saknas eller är ogiltig`); return []; }
      if (!/^[1-4]$/.test(orderText)) { issues.push(`${memberPath}.LegOrder måste vara 1–4`); return []; }
      const givenName = text(personName.Given), familyName = text(personName.Family);
      // En plats utan person (laget har inte satt löparen än) blir vakant.
      if (!givenName || !familyName) return [];
      const cardNumber = text(array(member.ControlCard)[0]);
      if (cardNumber && !CONTROL_CARD_PATTERN.test(cardNumber)) issues.push(`${memberPath}: ControlCard "${cardNumber}" är inte ett giltigt bricknummer`);
      const club = text(record(member.Organisation).Name);
      const memberFees = readAssignedFees(member.AssignedFee, `${memberPath}.AssignedFee`, issues);
      return [{ leg: Number(legText), legOrder: Number(orderText), givenName, familyName, ...(club ? { organisationName: club } : {}),
        ...(cardNumber ? { cardNumber } : {}), ...(memberFees.length > 0 ? { fees: memberFees } : {}) }];
    });
    const fees = readAssignedFees(team.AssignedFee, `${path}.AssignedFee`, issues);
    const services = readServiceRequests(team.ServiceRequest, `${path}.ServiceRequest`, issues);
    noteClassFees(classValue, classExternalId, className, `${path}.Class.Fee`);
    return { externalId, name, classExternalId, className, ...(organisationName ? { organisationName } : {}),
      ...(/^[1-9][0-9]{0,4}$/.test(bib) ? { bibNumber: Number(bib) } : {}), members,
      ...(fees.length > 0 ? { fees } : {}), ...(services.length > 0 ? { services } : {}) };
  });
  if (entries.length === 0 && teams.length === 0) issues.push("EntryList.PersonEntry saknas");
  if (issues.length > 0) throw new IofValidationError(issues);
  return { kind: "EntryList", entries, teams, ...(classFees.size > 0 ? { classFees: [...classFees.values()] } : {}), warnings };
}

function readStartTime(value: unknown, path: string, issues: string[]): string {
  const parsed = text(value);
  // XML Schema dateTime requires seconds.  Requiring an explicit zone here is
  // intentional: a local time cannot be safely mapped to the race snapshot.
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(parsed);
  if (!match) {
    issues.push(`${path} måste vara en ISO 8601-tid med Z eller explicit UTC-offset`);
    return parsed;
  }
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , zoneValue] = match;
  const zone = zoneValue ?? "";
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHours = zone === "Z" ? 0 : Number(zone.slice(1, 3));
  const offsetMinutes = zone === "Z" ? 0 : Number(zone.slice(4, 6));
  const calendar = new Date(Date.UTC(year, month - 1, day));
  const calendarValid = calendar.getUTCFullYear() === year
    && calendar.getUTCMonth() === month - 1
    && calendar.getUTCDate() === day;
  const offsetValid = zone === "Z"
    || (offsetHours <= 14 && offsetMinutes <= 59 && (offsetHours < 14 || offsetMinutes === 0));
  if (!calendarValid || hour > 23 || minute > 59 || second > 59 || !offsetValid || !Number.isFinite(Date.parse(parsed))) {
    issues.push(`${path} är en ogiltig ISO 8601-tid`);
    return parsed;
  }
  return new Date(parsed).toISOString();
}

function readStartList(root: XmlRecord): StartListImport {
  const issues: string[] = [];
  const warnings: string[] = [];
  const classStarts: ClassStartImport[] = [];
  const classIds = new Set<string>();
  const entryIds = new Set<string>();
  const classStartValues = array(root.ClassStart);

  if (classStartValues.length === 0) issues.push("StartList.ClassStart saknas");
  if (classStartValues.length > 500) issues.push("StartList får innehålla högst 500 ClassStart");
  if (count(root.TeamStart) > 0) issues.push("StartList.TeamStart stöds inte");

  const eventValues = array(root.Event);
  if (eventValues.length !== 1) issues.push("StartList.Event måste förekomma exakt en gång");
  const event = record(eventValues[0]);
  rejectUnexpectedKeys(
    event,
    ["Id", "Name", "StartTime", "EndTime", "Status", "Classification", "Position", "Map", "Race", "Extensions"],
    "StartList.Event",
    issues
  );
  if (count(event.Race) > 1) issues.push("StartList.Event får innehålla högst ett Race");

  let totalStarts = 0;
  for (const [classIndex, rawClassStart] of classStartValues.entries()) {
    const classStart = record(rawClassStart);
    const classPath = `ClassStart[${classIndex}]`;
    rejectUnexpectedKeys(
      classStart,
      ["Class", "Course", "StartName", "PersonStart", "TeamStart", "Extensions", "@_timeResolution", "@_modifyTime"],
      classPath,
      issues
    );
    if (count(classStart.TeamStart) > 0) issues.push(`${classPath}.TeamStart stöds inte`);

    const classValues = array(classStart.Class);
    if (classValues.length !== 1) {
      issues.push(`${classPath}.Class måste förekomma exakt en gång`);
    }
    const classValue = record(classValues[0]);
    rejectUnexpectedKeys(classValue, ["Id", "Name", "ShortName", "LongName", "Extensions", "@_modifyTime"], `${classPath}.Class`, issues);
    const classExternalId = requireText(classValue.Id, `${classPath}.Class.Id`, issues);
    if (classExternalId && classIds.has(classExternalId)) issues.push(`${classPath}.Class.Id ${classExternalId} förekommer flera gånger`);
    if (classExternalId) classIds.add(classExternalId);

    const personValues = array(classStart.PersonStart);
    if (personValues.length === 0) issues.push(`${classPath}.PersonStart saknas`);
    const starts: StartImport[] = [];
    for (const [personIndex, rawPersonStart] of personValues.entries()) {
      const personStart = record(rawPersonStart);
      const personPath = `${classPath}.PersonStart[${personIndex}]`;
      rejectUnexpectedKeys(personStart, ["EntryId", "Person", "Organisation", "Start", "Extensions", "@_modifyTime"], personPath, issues);
      // Översynen 2026-11-02: utan EntryId matchas löparen på Person.Id (som många program skriver i stället).
      const entryExternalId = text(personStart.EntryId);
      const personExternalId = text(record(personStart.Person).Id);
      if (!entryExternalId && !personExternalId) issues.push(`${personPath}.EntryId saknas (och Person.Id saknas, så löparen går inte att hitta)`);
      const identity = entryExternalId || `person:${personExternalId}`;
      if ((entryExternalId || personExternalId) && entryIds.has(identity)) {
        issues.push(`${personPath} ${entryExternalId ? `EntryId ${entryExternalId}` : `Person.Id ${personExternalId}`} förekommer flera gånger`);
      }
      entryIds.add(identity);

      const startValues = array(personStart.Start);
      if (startValues.length !== 1) {
        issues.push(`${personPath}.Start måste förekomma exakt en gång`);
      }
      const start = record(startValues[0]);
      rejectUnexpectedKeys(
        start,
        ["BibNumber", "StartTime", "Course", "ControlCard", "AssignedFee", "ServiceRequest", "Extensions", "@_raceNumber", "@_modifyTime"],
        `${personPath}.Start`,
        issues
      );
      const raceNumber = text(start["@_raceNumber"]);
      if (raceNumber && raceNumber !== "1") issues.push(`${personPath}.Start raceNumber måste saknas eller vara 1`);
      const startTimeValues = array(start.StartTime);
      if (startTimeValues.length !== 1) issues.push(`${personPath}.Start.StartTime måste förekomma exakt en gång`);
      const startTime = readStartTime(startTimeValues[0], `${personPath}.Start.StartTime`, issues);
      starts.push({ entryExternalId, ...(!entryExternalId && personExternalId ? { personExternalId } : {}), startTime });
    }
    totalStarts += personValues.length;
    const className = text(classValue.Name);
    if (classExternalId) classStarts.push({ classExternalId, ...(className ? { className } : {}), starts });
  }
  if (totalStarts === 0) issues.push("StartList saknar individuella starter");
  if (totalStarts > 10_000) issues.push("StartList får innehålla högst 10 000 PersonStart");
  if (issues.length > 0) throw new IofValidationError(issues);
  return { kind: "StartList", classes: classStarts, warnings };
}

/**
 * Tolkar IOF XML 3.0. Översynen 2026-11-02: felen säger vilket element och vilken rad i filen (`Rad 12: …`).
 */
export function parseIofXml(xml: string): IofImport {
  try {
    return parseIofXmlStrict(xml);
  } catch (error) {
    if (error instanceof IofValidationError) throw new IofValidationError(withLines(xml, error.issues));
    throw error;
  }
}

/**
 * En banfil (IOF XML 3.0 eller 2.0.3 CourseData) som kontroller och banor på kartan, för banläggningen. Samma kontroll
 * och samma fel som `parseIofXml`; en fil som inte är CourseData ger `IofValidationError`.
 */
export function readCourseLayout(xml: string): CourseLayoutImport {
  const parsed = parseIofXml(xml);
  if (parsed.kind !== "CourseData") throw new IofValidationError(["Filen är ingen banfil (CourseData)"]);
  return readCourseLayoutXml(xml);
}

function parseIofXmlStrict(xml: string): IofImport {
  if (FORBIDDEN_DECLARATION_PATTERN.test(xml)) {
    throw new IofValidationError(["DTD, DOCTYPE och ENTITY-deklarationer stöds inte"]);
  }
  const syntax = XMLValidator.validate(xml);
  if (syntax !== true) {
    throw new IofValidationError([`Rad ${syntax.err.line}, kolumn ${syntax.err.col}: filen är inte giltig XML (${syntax.err.msg})`]);
  }
  const document = record(parser.parse(xml));
  const rootName = document.CourseData
    ? "CourseData"
    : document.EntryList
      ? "EntryList"
      : document.StartList
        ? "StartList"
        : undefined;
  if (!rootName) throw new IofValidationError(["Roten måste vara CourseData, EntryList eller StartList"]);
  const root = record(document[rootName]);
  // ADR-0196: banfiler i IOF XML 2.0.3 (äldre OCAD och Condes) läses till samma modell.
  if (rootName === "CourseData" && isCourseDataV2(root)) return readCourseDataV2(root);
  const namespace = text(root["@_xmlns"]);
  if (namespace !== IOF_NAMESPACE) {
    throw new IofValidationError([`XML-namnrymden måste vara ${IOF_NAMESPACE}`]);
  }
  const version = text(root["@_iofVersion"]);
  if (version !== "3.0") throw new IofValidationError([`iofVersion ${version || "saknas"} stöds inte`]);
  const rootIssues: string[] = [];
  const commonRootKeys = ["@_xmlns", "@_xmlns:xsi", "@_xsi:schemaLocation", "@_iofVersion", "@_createTime", "@_creator"];
  rejectUnexpectedKeys(
    root,
    rootName === "CourseData"
      ? [...commonRootKeys, "Event", "RaceCourseData", "Extensions"]
      : rootName === "EntryList"
        ? [...commonRootKeys, "Event", "TeamEntry", "PersonEntry", "Extensions"]
        : [...commonRootKeys, "Event", "ClassStart", "Extensions"],
    rootName,
    rootIssues
  );
  const eventName = text(record(root.Event).Name);
  if (!eventName) rootIssues.push(`${rootName}.Event.Name saknas`);
  if (rootIssues.length > 0) throw new IofValidationError(rootIssues);
  if (rootName === "CourseData") return readCourseData(root);
  if (rootName === "EntryList") return readEntryList(root);
  return readStartList(root);
}
export * from "./gpx";
