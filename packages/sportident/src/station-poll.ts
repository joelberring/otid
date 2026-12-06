import { Command, MASTER_DIRECT } from "./constants";
import { encodeCommand, FrameDecoder } from "./frame";
import { NAK_RETRY_MS, STATION_REMOTE } from "./station-read";

/**
 * Ägaren 2026-12-06 («Läs automatiskt när en enhet läggs på», experimentellt, inte provat med riktig hårdvara): huvudstationen står kvar i
 * fjärrläge medan sidan frågar ungefär en gång i sekunden efter enheten som ligger mot den, med den minsta läsningen: GET_SYSTEM_VALUE
 * 0x00 med fyra byte (serienumret). Ett svar = en enhet ligger där; en ensam NAK (0x15) eller tystnad = ingen enhet (normalt, inget fel).
 * `MasterModeSession` ställer huvudstationen i fjärr- eller direktläge en gång (när serien börjar och slutar). Ingen I/O, som
 * `StationReadSession`.
 */
export const POLL_INTERVAL_MS = 1000;
/** Kortare tidsgräns för en fråga utan enhet (ms). */
export const POLL_TIMEOUT_MS = 400;

export type StationPollEvent = { readonly type: "present"; readonly serialNumber: number } | { readonly type: "absent"; readonly reason: "nak" | "timeout" };
export interface StationPollOutput { readonly send: readonly Uint8Array[]; readonly events: readonly StationPollEvent[]; readonly delayMs?: number | undefined }

export class StationPollSession {
  readonly #decoder = new FrameDecoder();
  #waiting = false;

  get expectsResponse(): boolean { return this.#waiting; }

  start(): StationPollOutput {
    this.#decoder.flush();
    this.#waiting = true;
    return { send: [encodeCommand(Command.GET_SYSTEM_VALUE, [0x00, 0x04])], events: [] };
  }

  receive(chunk: Uint8Array): StationPollOutput {
    const events: StationPollEvent[] = [];
    for (const event of this.#decoder.push(chunk)) {
      if (!this.#waiting) break;
      if (event.kind === "nak") { this.#waiting = false; events.push({ type: "absent", reason: "nak" }); }
      else if (event.kind === "frame" && event.frame.command === Command.GET_SYSTEM_VALUE && event.frame.data.length >= 5 && event.frame.data[0] === 0) {
        const d = event.frame.data;
        this.#waiting = false;
        events.push({ type: "present", serialNumber: ((d[1]! << 24) | (d[2]! << 16) | (d[3]! << 8) | d[4]!) >>> 0 });
      }
    }
    return { send: [], events };
  }

  timeout(): StationPollOutput {
    if (!this.#waiting) return { send: [], events: [] };
    this.#waiting = false;
    return { send: [], events: [{ type: "absent", reason: "timeout" }] };
  }
}

export type MasterModeEvent = { readonly type: "master-mode"; readonly ok: boolean };

/** Huvudstationen i fjärrläge (`remote`) eller direktläge; ett nytt försök efter en ensam NAK. */
export class MasterModeSession {
  readonly #decoder = new FrameDecoder();
  readonly #command: Uint8Array;
  #waiting = false;
  #retried = false;

  constructor(remote: boolean) { this.#command = encodeCommand(Command.SET_MASTER_SLAVE, [remote ? STATION_REMOTE : MASTER_DIRECT]); }

  get expectsResponse(): boolean { return this.#waiting; }

  start(): { send: readonly Uint8Array[]; events: readonly MasterModeEvent[] } {
    this.#decoder.flush();
    this.#waiting = true; this.#retried = false;
    return { send: [this.#command], events: [] };
  }

  receive(chunk: Uint8Array): { send: readonly Uint8Array[]; events: readonly MasterModeEvent[]; delayMs?: number } {
    for (const event of this.#decoder.push(chunk)) {
      if (!this.#waiting) break;
      if (event.kind === "frame" && event.frame.command === Command.SET_MASTER_SLAVE) { this.#waiting = false; return { send: [], events: [{ type: "master-mode", ok: true }] }; }
      if (event.kind === "nak") {
        if (this.#retried) { this.#waiting = false; return { send: [], events: [{ type: "master-mode", ok: false }] }; }
        this.#retried = true;
        return { send: [this.#command], events: [], delayMs: NAK_RETRY_MS };
      }
    }
    return { send: [], events: [] };
  }

  timeout(): { send: readonly Uint8Array[]; events: readonly MasterModeEvent[] } {
    if (!this.#waiting) return { send: [], events: [] };
    this.#waiting = false;
    return { send: [], events: [{ type: "master-mode", ok: false }] };
  }
}
