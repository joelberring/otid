import { Command, MASTER_DIRECT, NAK, SystemOffset } from "./constants";
import { encodeStationFrame, FrameDecoder } from "./frame";
import { ACTIVE_TIME_OFFSET, BACKUP_START, BACKUP_RECORD } from "./station-read";
import { encodeStationClock } from "./time";

/**
 * Ägaren 2026-12-05: en falsk huvudstation med en utbytbar kontrollenhet mot sig (fjärrläge), för Kontrollera enheter. Den håller
 * enhetens systemvärden (serienummer, modell, kod, läge med AIR+, batteri, aktiv tid, backuppekaren), klockan och backupminnet,
 * och svarar på SET_MASTER_SLAVE, GET_SYSTEM_VALUE, GET_TIME, GET_BACKUP, SET_TIME och SET_SYSTEM_VALUE som `StationReadSession`
 * och `StationWriteSession` skickar. `FakeSiStation` (avläsningens station med brickor) är orörd. Bara för tester och utveckling.
 */
export interface FakeUnit {
  readonly serialNumber: number;
  code: number;
  mode: number;
  /** Batteribytet som år, månad, dag. */
  readonly battery?: readonly [number, number, number] | undefined;
  /** Aktiv tid i minuter (0x7E–0x7F). */
  activeMinutes?: number | undefined;
  /** Enhetens klocka minus den falska nuvarande tiden, sekunder. */
  clockSeconds?: number | undefined;
  /** Antal poster i backupminnet. */
  readonly punches?: number | undefined;
  /** Svarar på skrivningar men ändrar ingenting. */
  readonly ignoreWrites?: boolean | undefined;
  /** Svarar inte alls (som när ingen enhet ligger mot huvudstationen). */
  readonly silent?: boolean | undefined;
  /** Ägaren 2026-12-06: så många av de närmaste skrivningarna (SET_TIME, SET_SYSTEM_VALUE) får en ensam NAK (0x15) i stället. */
  nakWrites?: number | undefined;
  /** Systemvärdet 0x70; förval som BSF9 577769: 0x30 i AIR+-läget (0x32–0x34), annars 0x38. */
  flags70?: number | undefined;
  /** Modellens id (0x0B–0x0C); förval 0x8198 (BSF8). */
  readonly modelId?: number | undefined;
}

export class FakeSiUnitStation {
  readonly #decoder = new FrameDecoder({ stationFrames: false });
  readonly #now: () => Date;
  #unit: FakeUnit | undefined;
  /** Skrivkommandon som enheten tagit emot (SET_TIME, SET_SYSTEM_VALUE) med sina data, i ordning. */
  readonly writes: { command: number; data: number[] }[] = [];

  readonly #absentNak: boolean;
  /** Frågor som fått svar «ingen enhet» (NAK eller tystnad). */
  absentReplies = 0;

  /**
   * `absent: "nak"` (ägaren 2026-12-06): huvudstationen svarar med en ensam NAK när ingen enhet ligger mot den, som den riktiga gjorde;
   * förval tystnad.
   */
  constructor(options: { now?: () => Date; absent?: "nak" | "silent" } = {}) {
    this.#now = options.now ?? (() => new Date());
    this.#absentNak = options.absent === "nak";
  }

  /** Lägger en enhet mot huvudstationen (undefined = ingen). */
  lay(unit: FakeUnit | undefined): void { this.#unit = unit; }

  systemValues(unit: FakeUnit): number[] {
    const v = new Array<number>(0x80).fill(0);
    const serial = unit.serialNumber;
    [v[0x00], v[0x01], v[0x02], v[0x03]] = [(serial >>> 24) & 0xff, (serial >> 16) & 0xff, (serial >> 8) & 0xff, serial & 0xff];
    [v[0x05], v[0x06], v[0x07]] = [0x36, 0x35, 0x36];
    const model = unit.modelId ?? 0x8198;
    [v[0x0b], v[0x0c]] = [(model >> 8) & 0xff, model & 0xff];
    v[0x0d] = 128;
    const [year, month, day] = unit.battery ?? [2024, 3, 1];
    [v[0x15], v[0x16], v[0x17]] = [year - 2000, month, day];
    // 1 000 mAh (0x36EE) och förbrukat i mAs (0x34–0x37) som på enheten 577769 2026-12-06.
    [v[0x19], v[0x1a]] = [0x36, 0xee];
    [v[0x34], v[0x35], v[0x36], v[0x37]] = [0x00, 0x12, 0x87, 0x5a];
    const pointer = BACKUP_START + (unit.punches ?? 0) * BACKUP_RECORD;
    [v[0x21], v[0x22]] = [(pointer >> 8) & 0xff, pointer & 0xff];
    v[0x70] = unit.flags70 ?? (unit.mode >= 0x32 && unit.mode <= 0x34 ? 0x30 : 0x38);
    v[SystemOffset.MODE] = unit.mode; v[SystemOffset.STATION_CODE] = unit.code & 0xff; v[0x73] = ((unit.code >> 8) & 0x03) << 6 | 0x05;
    v[SystemOffset.PROTOCOL] = 0x01;
    const active = unit.activeMinutes ?? 240;
    [v[ACTIVE_TIME_OFFSET], v[ACTIVE_TIME_OFFSET + 1]] = [(active >> 8) & 0xff, active & 0xff];
    return v;
  }

  /** Bytes från datorn; ger huvudstationens svar (ramar). */
  receive(bytes: Uint8Array): Uint8Array[] {
    const out: Uint8Array[] = [];
    for (const event of this.#decoder.push(bytes)) {
      if (event.kind !== "frame") continue;
      const { command, data } = event.frame;
      // Huvudstationen själv svarar alltid på lägesbytet; resten är enheten mot den.
      if (command === Command.SET_MASTER_SLAVE) { out.push(encodeStationFrame(command, 1, [data[0] ?? MASTER_DIRECT])); continue; }
      const unit = this.#unit;
      if (!unit || unit.silent) { this.absentReplies += 1; if (this.#absentNak) out.push(Uint8Array.of(NAK)); continue; }
      if (command === Command.GET_SYSTEM_VALUE) {
        // Adress och antal byte som frågan sa (0x00 och 0x80 för hela systemdata, 0x00 och 4 för serienumret).
        const start = data[0] ?? 0, length = data[1] ?? 0x80;
        out.push(encodeStationFrame(command, unit.code, [start, ...this.systemValues(unit).slice(start, start + length)]));
      }
      else if (command === Command.GET_TIME) out.push(encodeStationFrame(command, unit.code, this.#clock(unit)));
      else if (command === Command.GET_BACKUP) {
        const records = Array.from({ length: data[3]! }, (_, index) => index % BACKUP_RECORD === 2 ? 0x10 + Math.floor(index / BACKUP_RECORD) % 0xe0 : 0);
        out.push(encodeStationFrame(command, unit.code, [data[0]!, data[1]!, data[2]!, ...records]));
      } else if ((command === Command.SET_TIME || command === Command.SET_SYSTEM_VALUE) && (unit.nakWrites ?? 0) > 0) {
        unit.nakWrites = unit.nakWrites! - 1;
        out.push(Uint8Array.of(NAK));
      } else if (command === Command.SET_TIME) {
        this.writes.push({ command, data: [...data] });
        if (!unit.ignoreWrites) unit.clockSeconds = 0;
        out.push(encodeStationFrame(command, unit.code, [...data]));
      } else if (command === Command.SET_SYSTEM_VALUE) {
        this.writes.push({ command, data: [...data] });
        if (!unit.ignoreWrites) this.#setSystem(unit, data[0]!, [...data.subarray(1)]);
        out.push(encodeStationFrame(command, unit.code, [data[0]!]));
      }
    }
    return out;
  }

  #setSystem(unit: FakeUnit, start: number, values: number[]): void {
    const v = this.systemValues(unit);
    values.forEach((value, index) => { v[start + index] = value; });
    unit.mode = v[SystemOffset.MODE]!;
    unit.flags70 = v[0x70]!;
    unit.code = v[SystemOffset.STATION_CODE]! | ((v[0x73]! >> 6) & 0x03) << 8;
    unit.activeMinutes = (v[ACTIVE_TIME_OFFSET]! << 8) | v[ACTIVE_TIME_OFFSET + 1]!;
  }

  #clock(unit: FakeUnit): Uint8Array {
    const now = this.#now();
    const seconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + (unit.clockSeconds ?? 0);
    return Uint8Array.from(encodeStationClock({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(), secondsOfDay: seconds,
      milliseconds: 0 }, now.getDay()));
  }
}
