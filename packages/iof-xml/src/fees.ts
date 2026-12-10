/**
 * Avgifter i IOF XML 3.0 (fel efter Stockholm by Night 2026-12-09: Eventor fakturerar efter resultatfilens `AssignedFee`).
 * `Fee`, `AssignedFee` och `ServiceRequest` läses ur anmälningslistan och skrivs i resultatlistan. Belopp hålls i hela
 * ören (`amountMinor`) så att inga flyttal summeras; i XML skrivs de som decimaltal (`120`, `12.50`).
 */
import { array, record, text, type XmlRecord } from "./xml";
import { escapeXml, line, validateText } from "./result-list-xml";

export type IofFeeType = "Normal" | "Late";

export interface IofFee {
  /** `Fee/Id`: Eventors avgifts-id. Skrivs tillbaka orört så att Eventor känner igen avgiften. */
  readonly id?: string;
  readonly name: string;
  readonly amountMinor?: number;
  readonly taxableAmountMinor?: number;
  /** Procentuell avgift (t.ex. efteranmälan +50 %); har aldrig `amountMinor`. */
  readonly percentage?: number;
  readonly currency?: string;
  readonly type: IofFeeType;
  readonly validFrom?: string;
  readonly validTo?: string;
}

export interface IofAssignedFee {
  readonly fee: IofFee;
  readonly paidAmountMinor?: number;
}

export interface IofServiceRequest {
  readonly serviceId?: string;
  readonly serviceName: string;
  /** `Service/@type`, t.ex. MeOS `RentalCard`. */
  readonly serviceType?: string;
  readonly quantity: number;
  readonly fees: readonly IofAssignedFee[];
}

const AMOUNT = /^-?\d{1,9}(?:\.\d{1,6})?$/;
const MAX_FEES = 20;

/** "120", "120.00", "12.5" → ören. Ogiltigt belopp ger ett fel i `issues`. */
function amountMinor(value: unknown, path: string, issues: string[]): number | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  if (!AMOUNT.test(raw)) { issues.push(`${path} är inget belopp`); return undefined; }
  return Math.round(Number(raw) * 100);
}

function currency(value: unknown): string | undefined {
  const raw = text(record(value)["@_currency"]);
  return /^[A-Z]{3}$/.test(raw) ? raw : undefined;
}

function dateTime(value: unknown): string | undefined {
  const raw = text(value);
  return raw && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : undefined;
}

function readFee(value: unknown, path: string, issues: string[]): IofFee | undefined {
  const fee = record(value);
  const name = text(array(fee.Name)[0]);
  if (!name) { issues.push(`${path}.Name saknas`); return undefined; }
  const id = text(array(fee.Id)[0]);
  const amount = amountMinor(fee.Amount, `${path}.Amount`, issues);
  const taxable = amountMinor(fee.TaxableAmount, `${path}.TaxableAmount`, issues);
  const percentageText = text(fee.Percentage);
  const percentage = percentageText && /^-?\d{1,4}(?:\.\d+)?$/.test(percentageText) ? Number(percentageText) : undefined;
  if (percentageText && percentage === undefined) issues.push(`${path}.Percentage är ingen procentsats`);
  const type = text(fee["@_type"]) === "Late" ? "Late" : "Normal";
  const validFrom = dateTime(fee.ValidFromTime), validTo = dateTime(fee.ValidToTime);
  const feeCurrency = currency(fee.Amount);
  return { ...(id ? { id: id.slice(0, 64) } : {}), name: name.slice(0, 120), ...(amount !== undefined ? { amountMinor: amount } : {}),
    ...(taxable !== undefined ? { taxableAmountMinor: taxable } : {}),
    ...(amount === undefined && percentage !== undefined ? { percentage } : {}), ...(feeCurrency ? { currency: feeCurrency } : {}), type,
    ...(validFrom ? { validFrom } : {}), ...(validTo ? { validTo } : {}) };
}

/** `AssignedFee` (flera) under en anmälan, en lagmedlem eller en tjänst. */
export function readAssignedFees(value: unknown, path: string, issues: string[]): IofAssignedFee[] {
  const values = array(value);
  if (values.length > MAX_FEES) { issues.push(`${path} har fler än ${MAX_FEES} avgifter`); return []; }
  return values.flatMap((raw, index) => {
    const assigned = record(raw);
    const fee = readFee(assigned.Fee, `${path}[${index}].Fee`, issues);
    if (!fee) return [];
    const paid = amountMinor(assigned.PaidAmount, `${path}[${index}].PaidAmount`, issues);
    return [{ fee, ...(paid !== undefined ? { paidAmountMinor: paid } : {}) }];
  });
}

/** `ServiceRequest` (t.ex. hyrbricka) med tjänstens namn, antal och avgifter. */
export function readServiceRequests(value: unknown, path: string, issues: string[]): IofServiceRequest[] {
  const values = array(value);
  if (values.length > MAX_FEES) { issues.push(`${path} har fler än ${MAX_FEES} tjänster`); return []; }
  return values.flatMap((raw, index) => {
    const request = record(raw);
    const service: XmlRecord = record(request.Service);
    const serviceName = text(array(service.Name)[0]);
    if (!serviceName) { issues.push(`${path}[${index}].Service.Name saknas`); return []; }
    const serviceId = text(array(service.Id)[0]);
    const serviceType = text(service["@_type"]);
    const quantityText = text(request.RequestedQuantity) || "1";
    const quantity = /^\d{1,4}(?:\.\d+)?$/.test(quantityText) ? Number(quantityText) : 1;
    return [{ ...(serviceId ? { serviceId: serviceId.slice(0, 64) } : {}), serviceName: serviceName.slice(0, 120),
      ...(serviceType ? { serviceType: serviceType.slice(0, 64) } : {}), quantity,
      fees: readAssignedFees(request.AssignedFee, `${path}[${index}].AssignedFee`, issues) }];
  });
}

/** Klassens `Fee` (ClassList, eller `Class` i en anmälan när programmet skriver den). */
export function readClassFees(value: unknown, path: string, issues: string[]): IofFee[] {
  return array(value).slice(0, MAX_FEES).flatMap((raw, index) => readFee(raw, `${path}[${index}]`, issues) ?? []);
}

/** Ören som IOF-decimaltal: 12000 → "120", 1250 → "12.50". */
export function formatAmount(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  const whole = Math.floor(absolute / 100), rest = absolute % 100;
  return rest === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(rest).padStart(2, "0")}`;
}

function validateFee(fee: IofFee, path: string, issues: string[]) {
  validateText(fee.name, `${path}.name`, issues);
  if (fee.id !== undefined && !/^[0-9A-Za-z_.:-]{1,64}$/.test(fee.id)) issues.push(`${path}.id är ogiltigt`);
  for (const [field, value] of [["amountMinor", fee.amountMinor], ["taxableAmountMinor", fee.taxableAmountMinor]] as const) {
    if (value !== undefined && (!Number.isSafeInteger(value) || Math.abs(value) > 100_000_000)) issues.push(`${path}.${field} är ogiltigt`);
  }
  if (fee.amountMinor === undefined) issues.push(`${path}.amountMinor saknas (procentavgifter räknas om till belopp före exporten)`);
  if (fee.currency !== undefined && !/^[A-Z]{3}$/.test(fee.currency)) issues.push(`${path}.currency är ogiltig`);
}

export function validateFees(fees: readonly IofAssignedFee[] | undefined, services: readonly IofServiceRequest[] | undefined, path: string,
  issues: string[]): void {
  for (const [index, assigned] of (fees ?? []).entries()) {
    validateFee(assigned.fee, `${path}.fees[${index}]`, issues);
    if (assigned.paidAmountMinor !== undefined && !Number.isSafeInteger(assigned.paidAmountMinor)) issues.push(`${path}.fees[${index}].paidAmountMinor är ogiltigt`);
  }
  for (const [index, service] of (services ?? []).entries()) {
    validateText(service.serviceName, `${path}.services[${index}].serviceName`, issues);
    if (!(service.quantity > 0) || !Number.isFinite(service.quantity)) issues.push(`${path}.services[${index}].quantity är ogiltigt`);
    validateFees(service.fees, undefined, `${path}.services[${index}]`, issues);
  }
}

function serializeAssignedFee(lines: string[], indent: number, assigned: IofAssignedFee, fallbackCurrency: string) {
  const fee = assigned.fee;
  const money = fee.currency ?? fallbackCurrency;
  line(lines, indent, "<AssignedFee>");
  // IOF 3.0 Fee: Id, Name, Amount, TaxableAmount, (Percentage), ValidFromTime, ValidToTime; type som attribut.
  line(lines, indent + 1, fee.type === "Late" ? '<Fee type="Late">' : "<Fee>");
  if (fee.id !== undefined) line(lines, indent + 2, `<Id>${escapeXml(fee.id)}</Id>`);
  line(lines, indent + 2, `<Name>${escapeXml(fee.name)}</Name>`);
  line(lines, indent + 2, `<Amount currency="${escapeXml(money)}">${formatAmount(fee.amountMinor ?? 0)}</Amount>`);
  if (fee.taxableAmountMinor !== undefined) {
    line(lines, indent + 2, `<TaxableAmount currency="${escapeXml(money)}">${formatAmount(fee.taxableAmountMinor)}</TaxableAmount>`);
  }
  if (fee.validFrom !== undefined) line(lines, indent + 2, `<ValidFromTime>${escapeXml(fee.validFrom)}</ValidFromTime>`);
  if (fee.validTo !== undefined) line(lines, indent + 2, `<ValidToTime>${escapeXml(fee.validTo)}</ValidToTime>`);
  line(lines, indent + 1, "</Fee>");
  if (assigned.paidAmountMinor !== undefined) {
    line(lines, indent + 1, `<PaidAmount currency="${escapeXml(money)}">${formatAmount(assigned.paidAmountMinor)}</PaidAmount>`);
  }
  line(lines, indent, "</AssignedFee>");
}

/** `AssignedFee` och sedan `ServiceRequest`, i schemats ordning (efter ControlCard, eller efter lagets TeamMemberResult). */
export function serializeFees(lines: string[], indent: number, fees: readonly IofAssignedFee[] | undefined,
  services: readonly IofServiceRequest[] | undefined, fallbackCurrency = "SEK"): void {
  for (const assigned of fees ?? []) serializeAssignedFee(lines, indent, assigned, fallbackCurrency);
  for (const service of services ?? []) {
    line(lines, indent, "<ServiceRequest>");
    line(lines, indent + 1, service.serviceType ? `<Service type="${escapeXml(service.serviceType)}">` : "<Service>");
    if (service.serviceId !== undefined) line(lines, indent + 2, `<Id>${escapeXml(service.serviceId)}</Id>`);
    line(lines, indent + 2, `<Name>${escapeXml(service.serviceName)}</Name>`);
    line(lines, indent + 1, "</Service>");
    line(lines, indent + 1, `<RequestedQuantity>${service.quantity}</RequestedQuantity>`);
    for (const assigned of service.fees) serializeAssignedFee(lines, indent + 1, assigned, fallbackCurrency);
    line(lines, indent, "</ServiceRequest>");
  }
}
