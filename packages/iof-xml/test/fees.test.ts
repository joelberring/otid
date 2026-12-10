import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { formatAmount, IofValidationError, parseIofXml, serializeIofResultList, type IofResultListProjection } from "../src";

function fixture(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../../../fixtures/iof/${name}`, import.meta.url)), "utf8");
}

/** IOF.xsd vendlas inte (README); med IOF_XSD satt valideras filen med xmllint som i steg 38. */
function validateAgainstXsd(xml: string) {
  const xsd = process.env.IOF_XSD;
  if (!xsd || !existsSync(xsd)) return;
  const file = join(mkdtempSync(join(tmpdir(), "otid-fees-")), "result.xml");
  writeFileSync(file, xml);
  expect(() => execFileSync("xmllint", ["--noout", "--schema", xsd, file], { stdio: "pipe" })).not.toThrow();
}

describe("avgifter i anmälningslistan (fel efter SBN 2026-12-09)", () => {
  it("läser AssignedFee, ServiceRequest och klassens Fee med Eventors id", () => {
    const parsed = parseIofXml(fixture("entry-list-fees.xml"));
    if (parsed.kind !== "EntryList") throw new Error("Förväntade EntryList");
    const [ada, bo, cea] = parsed.entries;
    expect(ada!.fees).toEqual([{ fee: { id: "9001", name: "Ordinarie", amountMinor: 12_000, taxableAmountMinor: 0, currency: "SEK",
      type: "Normal" }, paidAmountMinor: 0 }]);
    expect(bo!.fees!.map(row => [row.fee.id, row.fee.type, row.fee.amountMinor])).toEqual([["9001", "Normal", 12_000], ["9002", "Late", 6_000]]);
    expect(bo!.services).toEqual([{ serviceId: "9003", serviceName: "Hyrbricka", quantity: 1,
      fees: [{ fee: { id: "9004", name: "Hyrbricka", amountMinor: 3_000, currency: "SEK", type: "Normal" } }] }]);
    expect(cea!.fees![0]).toMatchObject({ fee: { amountMinor: 7_050 }, paidAmountMinor: 7_050 });
    expect(parsed.classFees).toEqual([{ classExternalId: "class-h21", className: "H21",
      fees: [{ id: "9001", name: "Ordinarie", amountMinor: 12_000, currency: "SEK", type: "Normal" }] }]);
  });

  it("läser lagets och lagmedlemmarnas avgifter och procentavgifter", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<EntryList xmlns="http://www.orienteering.org/datastandard/3.0" iofVersion="3.0">
  <Event><Name>Stafett</Name></Event>
  <TeamEntry><Id>lag-1</Id><Name>Påhittet 1</Name><Class><Id>s</Id><Name>Stafett</Name></Class>
    <TeamEntryPerson><Person><Name><Family>Ett</Family><Given>Sträcka</Given></Name></Person><Leg>1</Leg>
      <AssignedFee><Fee><Name>Sträckavgift</Name><Amount>50</Amount></Fee></AssignedFee></TeamEntryPerson>
    <AssignedFee><Fee><Id>77</Id><Name>Lagavgift</Name><Amount currency="SEK">300</Amount></Fee></AssignedFee>
    <AssignedFee><Fee type="Late"><Name>Efteranmälan</Name><Percentage>50</Percentage></Fee></AssignedFee>
  </TeamEntry>
</EntryList>`;
    const parsed = parseIofXml(xml);
    if (parsed.kind !== "EntryList") throw new Error("Förväntade EntryList");
    expect(parsed.teams[0]!.fees).toEqual([{ fee: { id: "77", name: "Lagavgift", amountMinor: 30_000, currency: "SEK", type: "Normal" } },
      { fee: { name: "Efteranmälan", percentage: 50, type: "Late" } }]);
    expect(parsed.teams[0]!.members[0]!.fees).toEqual([{ fee: { name: "Sträckavgift", amountMinor: 5_000, type: "Normal" } }]);
  });

  it("avvisar ett belopp som inte är ett tal, med rad", () => {
    const xml = fixture("entry-list-fees.xml").replace('<Amount currency="SEK">70.50</Amount>', '<Amount currency="SEK">sjuttio</Amount>');
    let issues: readonly string[] = [];
    try { parseIofXml(xml); } catch (error) { issues = (error as IofValidationError).issues; }
    expect(issues.join()).toMatch(/PersonEntry\[2\]\.AssignedFee\[0\]\.Fee\.Amount är inget belopp/);
  });

  it("skriver belopp som IOF-decimaltal", () => {
    expect([formatAmount(12_000), formatAmount(7_050), formatAmount(5), formatAmount(-1_500)]).toEqual(["120", "70.50", "0.05", "-15"]);
  });
});

describe("avgifter i resultatlistan", () => {
  const projection: IofResultListProjection = { status: "Snapshot", eventName: "Avgiftstest", classes: [{
    className: "H21", classExternalId: "class-h21",
    results: [{ entryExternalId: "fee-bo", givenName: "Bo", familyName: "Kassör", status: "DNS", expectedControls: [], splits: [],
      cardNumber: "812002",
      assignedFees: [{ fee: { id: "9001", name: "Ordinarie", amountMinor: 12_000, currency: "SEK", type: "Normal" } },
        { fee: { id: "9002", name: "Efteranmälan", amountMinor: 6_000, type: "Late" }, paidAmountMinor: 6_000 }],
      serviceRequests: [{ serviceId: "9003", serviceName: "Hyrbricka", quantity: 1,
        fees: [{ fee: { id: "9004", name: "Hyrbricka", amountMinor: 3_000, type: "Normal" } }] }] }]
  }, {
    className: "Stafett", results: [], teamResults: [{ name: "Påhittet 1", bibNumber: 1, legCount: 2, status: "DNS",
      members: [{ leg: 1, result: { givenName: "Sträcka", familyName: "Ett", status: "DNS", expectedControls: [], splits: [],
        assignedFees: [{ fee: { name: "Sträckavgift", amountMinor: 5_000, type: "Normal" } }] } }],
      assignedFees: [{ fee: { id: "77", name: "Lagavgift", amountMinor: 30_000, type: "Normal" } }] }]
  }] };

  it("skriver AssignedFee och ServiceRequest sist i Result och efter lagets TeamMemberResult", () => {
    const xml = new TextDecoder().decode(serializeIofResultList(projection));
    const person = xml.slice(xml.indexOf("<PersonResult>"), xml.indexOf("</PersonResult>"));
    const order = ["<Status>DidNotStart</Status>", "<ControlCard", "<AssignedFee>", '<Fee type="Late">', "<ServiceRequest>", "</Result>"]
      .map(tag => person.indexOf(tag));
    expect(order.every((position, index) => position > 0 && (index === 0 || position > order[index - 1]!))).toBe(true);
    expect(person).toContain('<Id>9001</Id>');
    expect(person).toContain('<Amount currency="SEK">120</Amount>');
    expect(person).toContain('<PaidAmount currency="SEK">60</PaidAmount>');
    expect(person).toContain("<RequestedQuantity>1</RequestedQuantity>");
    const team = xml.slice(xml.indexOf("<TeamResult>"), xml.indexOf("</TeamResult>"));
    expect(team.lastIndexOf("</TeamMemberResult>")).toBeLessThan(team.indexOf("<Name>Lagavgift</Name>"));
    expect(team.indexOf("<Name>Sträckavgift</Name>")).toBeLessThan(team.indexOf("</TeamMemberResult>"));
    validateAgainstXsd(xml);
  });

  it("avvisar en procentavgift som inte räknats om till belopp", () => {
    const broken = { ...projection, classes: [{ className: "H21", results: [{ givenName: "Bo", familyName: "Kassör", status: "DNS" as const,
      expectedControls: [], splits: [], assignedFees: [{ fee: { name: "Efteranmälan", percentage: 50, type: "Late" as const } }] }] }] };
    expect(() => serializeIofResultList(broken)).toThrow(/amountMinor saknas/);
  });
});
