import { Command, MASTER_DIRECT, StationMode, SystemOffset } from "./constants";
import { encodeCommand, FrameDecoder } from "./frame";
import { ACTIVE_TIME_OFFSET, airPlusOf, NAK_RETRY_MS, parseStationSystem, STATION_REMOTE, type StationSystemData } from "./station-read";
import { decodeStationClock, encodeStationClock, type StationClock } from "./time";

/**
 * Ägaren 2026-11-08: ställa in en enhet före tävlingen utan Config+: klockan, koden och läget. Inget annat skrivs. Efter
 * skrivningen läses systemdata och klockan igen, så att det syns om enheten tog emot ändringen. Som `StationReadSession`
 * pratar sessionen med enheten som ligger mot huvudstationen (fjärr) och ställer tillbaka huvudstationen i direktläge.
 *
 * SET_SYSTEM_VALUE (0x82) med adress och värden (läget 0x71, koden 0x72 och kodens två höga bitar i 0x73 där övriga bitar
 * behålls) är `captured` på en BSF9 2026-12-06 (serie 577769, modell 0x819E, programversion 656): läget 0x02 skrevs och lästes
 * tillbaka efter ett NAK, och 0x12 lästes tillbaka som 0x32 (se `WritableMode`; docs/sportident.md). SET_TIME (0xF6) med
 * samma sju byte som GET_TIME-svaret är fortfarande `untested`.
 */
export const WRITABLE_MODES = [StationMode.CONTROL, StationMode.START, StationMode.FINISH, StationMode.CLEAR, StationMode.CHECK] as const;
export const MAX_STATION_CODE = 511;
/**
 * Ägaren 2026-12-06, observerat på en BSF9 (serie 577769, programversion 656) och jämfört med Config+: «CN – Control» är 0x70 = 0x38,
 * 0x71 = 0x02; «BC CN – Beacon Control» (AIR+ kontroll, beröringsfri stämpling med SIAC provad) är 0x70 = 0x30, 0x71 = 0x32. Bit 0x08 i
 * 0x70 är alltså nollad i AIR+-läget och satt annars, och AIR+-läget är grundläget | 0x30. O-Tids första skrivning (bara 0x71 = 0x12)
 * gav det ofullständiga läget 0x70 = 0x38 / 0x71 = 0x32 (`airPlusIncomplete`).
 *
 * AIR+ skrivs bara för kontroll (0x02 ↔ 0x32). Start och mål (0x33, 0x34) är avkodade i analogi men skrivs inte förrän det är provat.
 */
export const AIR_PLUS_CONTROL = 0x32;
/** Bit 0x08 i 0x70: satt i vanliga lägen, nollad i AIR+-läget (se `AIR_PLUS_CONTROL`). */
export const PLAIN_MODE_FLAG = 0x08;
export type WritableMode = (typeof WRITABLE_MODES)[number] | typeof AIR_PLUS_CONTROL;

/** AIR+-läget (0x32–0x34) med bit 0x08 i 0x70 kvar: O-Tids ofullständiga skrivning 2026-12-06; ska ställas om. */
export const airPlusIncomplete = (system: Pick<StationSystemData, "mode" | "flags70">) =>
  system.mode >= 0x32 && system.mode <= 0x34 && (system.flags70 & PLAIN_MODE_FLAG) !== 0;

/** Skrivningen av läge och kod börjar på 0x70 (bit 0x08 satt eller nollad efter läget) när den gäller AIR+ före eller efter. */
const writes70 = (before: StationSystemData, mode: number) => mode === AIR_PLUS_CONTROL || airPlusOf(before.mode) === true;

/**
 * Ägaren 2026-12-05: aktiv tid i minuter (0x7E–0x7F). SPORTident anger 2 minuter till 95 timmar; en enhet i beacon-läge under
 * en huvudstation i utökat läge får minst 12 timmar.
 */
export const MIN_ACTIVE_MINUTES = 2;
export const MAX_ACTIVE_MINUTES = 95 * 60;

export interface StationWritePlan {
  /** Klockan att ställa (lokal tid) och veckodagen (0 = söndag). */
  readonly time?: { readonly clock: StationClock; readonly dayOfWeek: number } | undefined;
  /**
   * Ägaren 2026-12-06 (klockan exakt): klockan att ställa räknad i ögonblicket då SET_TIME skickas (också vid nytt försök), i stället
   * för `time` som räknades när planen gjordes.
   */
  readonly timeNow?: (() => { readonly clock: StationClock; readonly dayOfWeek: number }) | undefined;
  readonly code?: number | undefined;
  readonly mode?: WritableMode | undefined;
  /** Aktiv tid i minuter (`MIN_ACTIVE_MINUTES`–`MAX_ACTIVE_MINUTES`). */
  readonly activeMinutes?: number | undefined;
  /**
   * Ägaren 2026-12-05 (Kontrollera enheter i serie): skriv bara om enheten mot huvudstationen har det här serienumret. Är det en
   * annan enhet skrivs ingenting och sessionen ger `wrong-unit`.
   */
  readonly expectSerial?: number | undefined;
}

export interface StationWriteReport {
  readonly before: StationSystemData;
  readonly after: StationSystemData;
  readonly clockAfter: StationClock | null;
  /** Koden och läget är som planen sa (sant när de inte skulle ändras). */
  readonly codeOk: boolean;
  readonly modeOk: boolean;
  /** Den aktiva tiden är som planen sa (sant när den inte skulle ändras). */
  readonly activeOk: boolean;
}

export type StationWriteEvent =
  | { readonly type: "no-station" }
  | { readonly type: "station-written"; readonly report: StationWriteReport }
  | { readonly type: "write-failed"; readonly reason: "timeout" | "nak" | "unexpected" | "invalid-plan" | "wrong-unit"; readonly before?: StationSystemData | undefined };

/** `delayMs`: vänta så länge innan `send` skickas (nytt försök efter NAK). */
export interface StationWriteOutput { readonly send: readonly Uint8Array[]; readonly events: readonly StationWriteEvent[]; readonly delayMs?: number | undefined }

type Step = "set-time" | "set-config" | "set-active" | "read-after" | "read-clock";
/** Steg som görs om en gång efter en ensam NAK (skrivningarna och efterläsningen). */
const RETRY_STEPS: readonly Step[] = ["set-time", "set-config", "set-active", "read-after"];
type State =
  | { readonly name: "idle" }
  | { readonly name: "set-target" }
  | { readonly name: "read-before"; retried?: boolean }
  | { readonly name: "writing"; readonly step: Step; readonly before: StationSystemData; after?: StationSystemData; readonly steps: readonly Step[];
      retried?: boolean }
  | { readonly name: "restore"; readonly event: StationWriteEvent };

export function validWritePlan(plan: StationWritePlan): boolean {
  if (plan.code !== undefined && (!Number.isInteger(plan.code) || plan.code < 1 || plan.code > MAX_STATION_CODE)) return false;
  if (plan.mode !== undefined && ![...WRITABLE_MODES, AIR_PLUS_CONTROL].includes(plan.mode)) return false;
  if (plan.activeMinutes !== undefined && (!Number.isInteger(plan.activeMinutes) || plan.activeMinutes < MIN_ACTIVE_MINUTES
    || plan.activeMinutes > MAX_ACTIVE_MINUTES)) return false;
  return plan.time !== undefined || plan.timeNow !== undefined || plan.code !== undefined || plan.mode !== undefined || plan.activeMinutes !== undefined;
}

export class StationWriteSession {
  readonly #decoder = new FrameDecoder();
  #state: State = { name: "idle" };
  readonly #plan: StationWritePlan;
  readonly #remote: boolean;
  readonly frames: Uint8Array[] = [];

  constructor(plan: StationWritePlan, options: { remote?: boolean } = {}) { this.#plan = plan; this.#remote = options.remote ?? true; }

  get expectsResponse(): boolean { return this.#state.name !== "idle"; }

  start(): StationWriteOutput {
    if (!validWritePlan(this.#plan)) return { send: [], events: [{ type: "write-failed", reason: "invalid-plan" }] };
    this.#decoder.flush();
    this.frames.length = 0;
    this.#state = { name: "set-target" };
    return { send: [encodeCommand(Command.SET_MASTER_SLAVE, [this.#remote ? STATION_REMOTE : MASTER_DIRECT])], events: [] };
  }

  receive(chunk: Uint8Array): StationWriteOutput {
    const send: Uint8Array[] = [];
    const events: StationWriteEvent[] = [];
    let delayMs: number | undefined;
    for (const event of this.#decoder.push(chunk)) {
      if (event.kind === "frame") { this.frames.push(event.frame.raw); this.#onFrame(event.frame.command, event.frame.data, send, events); }
      else if (event.kind === "nak") {
        const state = this.#state;
        if (state.name === "writing" && RETRY_STEPS.includes(state.step) && !state.retried) {
          // Ett nytt försök med samma kommando efter en stund; ett andra NAK ger fel som förut.
          state.retried = true;
          this.#next(state, send);
          delayMs = NAK_RETRY_MS;
        } else if (state.name === "read-before" && !state.retried) {
          // Ägaren 2026-12-06: också läsningen (GET_SYSTEM_VALUE) fick en gång en ensam NAK.
          state.retried = true;
          send.push(encodeCommand(Command.GET_SYSTEM_VALUE, [0x00, 0x80]));
          delayMs = NAK_RETRY_MS;
        } else this.#fail("nak", send, events);
      }
    }
    return { send, events, ...(delayMs !== undefined ? { delayMs } : {}) };
  }

  timeout(): StationWriteOutput {
    const send: Uint8Array[] = [];
    const events: StationWriteEvent[] = [];
    this.#decoder.flush();
    this.#fail("timeout", send, events);
    return { send, events };
  }

  #fail(reason: "timeout" | "nak" | "unexpected", send: Uint8Array[], events: StationWriteEvent[]): void {
    const state = this.#state;
    if (state.name === "idle") return;
    // Klockan efteråt är bara en kontroll: utan svar (tystnad eller NAK) blir rapporten utan den. Skrivningen och
    // efterläsningen av systemdata har redan lyckats.
    if (state.name === "writing" && state.step === "read-clock" && state.after) { this.#done(state.before, state.after, null, send, events); return; }
    if (state.name === "restore") { this.#state = { name: "idle" }; events.push(state.event); return; }
    if (state.name === "set-target" || state.name === "read-before") {
      this.#state = { name: "idle" };
      if (this.#remote) send.push(encodeCommand(Command.SET_MASTER_SLAVE, [MASTER_DIRECT]));
      events.push({ type: "no-station" });
      return;
    }
    this.#restore({ type: "write-failed", reason, before: state.before }, send, events);
  }

  #onFrame(command: number, data: Uint8Array, send: Uint8Array[], events: StationWriteEvent[]): void {
    const state = this.#state;
    switch (state.name) {
      case "idle": return;
      case "set-target":
        if (command !== Command.SET_MASTER_SLAVE) return;
        this.#state = { name: "read-before" };
        send.push(encodeCommand(Command.GET_SYSTEM_VALUE, [0x00, 0x80]));
        return;
      case "read-before": {
        if (command !== Command.GET_SYSTEM_VALUE) return;
        const before = parseStationSystem(data);
        if (!before) { this.#restore({ type: "write-failed", reason: "unexpected" }, send, events); return; }
        if (this.#plan.expectSerial !== undefined && before.serialNumber !== this.#plan.expectSerial) {
          this.#restore({ type: "write-failed", reason: "wrong-unit", before }, send, events);
          return;
        }
        const steps: Step[] = [...(this.#plan.time || this.#plan.timeNow ? ["set-time" as const] : []),
          ...(this.#plan.code !== undefined || this.#plan.mode !== undefined ? ["set-config" as const] : []),
          ...(this.#plan.activeMinutes !== undefined ? ["set-active" as const] : []), "read-after", "read-clock"];
        this.#next({ name: "writing", step: steps[0]!, before, steps }, send);
        return;
      }
      case "writing": {
        const expected = { "set-time": Command.SET_TIME, "set-config": Command.SET_SYSTEM_VALUE, "set-active": Command.SET_SYSTEM_VALUE,
          "read-after": Command.GET_SYSTEM_VALUE, "read-clock": Command.GET_TIME }[state.step];
        if (command !== expected) return;
        if (state.step === "read-after") {
          const after = parseStationSystem(data);
          if (!after) { this.#restore({ type: "write-failed", reason: "unexpected", before: state.before }, send, events); return; }
          state.after = after;
        }
        if (state.step === "read-clock") { this.#done(state.before, state.after!, decodeStationClock(data) ?? null, send, events); return; }
        const index = state.steps.indexOf(state.step);
        this.#next({ ...state, step: state.steps[index + 1]!, retried: false }, send);
        return;
      }
      case "restore":
        if (command === Command.SET_MASTER_SLAVE) { this.#state = { name: "idle" }; events.push(state.event); }
        return;
    }
  }

  #next(state: Extract<State, { name: "writing" }>, send: Uint8Array[]): void {
    this.#state = state;
    const plan = this.#plan;
    if (state.step === "set-time") {
      const time = plan.timeNow?.() ?? plan.time!;
      send.push(encodeCommand(Command.SET_TIME, encodeStationClock(time.clock, time.dayOfWeek)));
    } else if (state.step === "set-config") {
      // Läget (0x71), koden (0x72) och 0x73 med kodens två höga bitar; det som inte ändras skrivs med sitt gamla värde. Gäller det
      // AIR+ (före eller efter) börjar skrivningen på 0x70 med bit 0x08 nollad för AIR+ och satt annars, övriga bitar kvar.
      const mode = plan.mode ?? state.before.mode;
      const code = plan.code ?? state.before.code;
      const flags = (state.before.flags73 & 0x3f) | ((code >> 8) & 0x03) << 6;
      const values = [mode, code & 0xff, flags];
      if (writes70(state.before, mode)) {
        const flags70 = airPlusOf(mode) ? state.before.flags70 & ~PLAIN_MODE_FLAG : state.before.flags70 | PLAIN_MODE_FLAG;
        send.push(encodeCommand(Command.SET_SYSTEM_VALUE, [SystemOffset.MODE - 1, flags70, ...values]));
      } else send.push(encodeCommand(Command.SET_SYSTEM_VALUE, [SystemOffset.MODE, ...values]));
    } else if (state.step === "set-active") {
      // Bara de två byten för den aktiva tiden (0x7E–0x7F), högsta byten först.
      const minutes = plan.activeMinutes!;
      send.push(encodeCommand(Command.SET_SYSTEM_VALUE, [ACTIVE_TIME_OFFSET, (minutes >> 8) & 0xff, minutes & 0xff]));
    } else if (state.step === "read-after") send.push(encodeCommand(Command.GET_SYSTEM_VALUE, [0x00, 0x80]));
    else send.push(encodeCommand(Command.GET_TIME));
  }

  #done(before: StationSystemData, after: StationSystemData, clockAfter: StationClock | null, send: Uint8Array[], events: StationWriteEvent[]): void {
    const report: StationWriteReport = { before, after, clockAfter,
      codeOk: this.#plan.code === undefined || after.code === this.#plan.code,
      modeOk: this.#modeOk(before, after),
      activeOk: this.#plan.activeMinutes === undefined || after.activeMinutes === this.#plan.activeMinutes };
    this.#restore({ type: "station-written", report }, send, events);
  }

  /** Läget som planen sa, och bit 0x08 i 0x70 som avsett när 0x70 skrevs. */
  #modeOk(before: StationSystemData, after: StationSystemData): boolean {
    const plan = this.#plan;
    if (plan.mode === undefined && plan.code === undefined) return true;
    const mode = plan.mode ?? before.mode;
    if (after.mode !== mode) return false;
    return !writes70(before, mode) || ((after.flags70 & PLAIN_MODE_FLAG) === 0) === (airPlusOf(mode) === true);
  }

  #restore(event: StationWriteEvent, send: Uint8Array[], events: StationWriteEvent[]): void {
    if (!this.#remote) { this.#state = { name: "idle" }; events.push(event); return; }
    this.#state = { name: "restore", event };
    send.push(encodeCommand(Command.SET_MASTER_SLAVE, [MASTER_DIRECT]));
  }
}
