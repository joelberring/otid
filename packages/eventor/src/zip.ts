import { crc32, createInflateRaw, type InflateRaw } from "node:zlib";
import { fail } from "./xml";

/**
 * Eventors zippade export (`zip=true`, löpardatabasen, PLAN.md steg 29): en egen, liten strömmande zip-läsare. Den läser
 * lokala filhuvuden (0x04034b50) i ordning och lämnar innehållet i den första filen vars namn slutar på `.xml`, bit för bit
 * medan svaret kommer. Metod 0 (stored) och 8 (deflate, packas upp med `zlib.createInflateRaw`) stöds, även med flagga bit 3
 * (datadeskriptor efter datan, storleken okänd i huvudet) och ZIP64-storlekar. Krypterade filer och andra metoder avvisas.
 * Centralkatalogen läses inte. CRC-32 och storlek kontrolleras mot huvudet eller datadeskriptorn innan sista biten lämnas.
 *
 * Felen är adapterns koder: INVALID_XML för en trasig eller oväntad zip, RESPONSE_TOO_LARGE när uppackad storlek passerar
 * gränsen. Den packade storleken räknas av den som läser svaret.
 */
export interface UnzipLimits {
  /** Högsta uppackade storlek (summa av det som lämnas och det som hoppas över). */
  readonly maxUnpackedBytes: number;
}

const LOCAL_HEADER = 0x04034b50;
const DATA_DESCRIPTOR = 0x08074b50;
const UNKNOWN_32 = 0xffffffff;

/** Början av svaret ser ut som en zip ("PK\x03\x04"). */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Läser bytes ur en ström med möjlighet att lägga tillbaka det som inte användes. */
class ByteReader {
  private readonly queue: Uint8Array[] = [];
  private buffered = 0;
  private done = false;

  constructor(private readonly source: AsyncIterator<Uint8Array>) {}

  /** Läser in tills minst `count` bytes finns. Ger false om strömmen tar slut före. */
  async fill(count: number): Promise<boolean> {
    while (this.buffered < count && !this.done) {
      const next = await this.source.next();
      if (next.done) { this.done = true; break; }
      if (next.value.byteLength > 0) { this.queue.push(next.value); this.buffered += next.value.byteLength; }
    }
    return this.buffered >= count;
  }

  /** Tar exakt `count` bytes (som måste finnas efter `fill`). */
  take(count: number): Uint8Array {
    const out = new Uint8Array(count);
    let offset = 0;
    while (offset < count) {
      const head = this.queue[0]!;
      const used = Math.min(head.byteLength, count - offset);
      out.set(head.subarray(0, used), offset);
      offset += used;
      if (used === head.byteLength) this.queue.shift(); else this.queue[0] = head.subarray(used);
    }
    this.buffered -= count;
    return out;
  }

  /** Nästa bit: först det som redan ligger i kön, sedan strömmen. Undefined när allt är läst. */
  async next(max = Number.POSITIVE_INFINITY): Promise<Uint8Array | undefined> {
    if (this.buffered === 0 && !(await this.fill(1))) return undefined;
    const head = this.queue[0]!;
    if (head.byteLength <= max) { this.queue.shift(); this.buffered -= head.byteLength; return head; }
    return this.take(max);
  }

  /** Lägger tillbaka bytes först i kön (det som inflate inte använde). */
  unshift(bytes: Uint8Array): void {
    if (bytes.byteLength === 0) return;
    this.queue.unshift(bytes);
    this.buffered += bytes.byteLength;
  }
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

interface EntryHeader {
  readonly name: string;
  readonly method: number;
  readonly descriptor: boolean;
  readonly crc: number;
  readonly packedSize: number;
  readonly size: number;
}

/** ZIP64-fältet (id 1): uppackad och packad storlek i den ordningen, bara de som är 0xFFFFFFFF i huvudet. */
function zip64Sizes(extra: Uint8Array, size: number, packedSize: number): { size: number; packedSize: number } {
  const data = view(extra);
  for (let offset = 0; offset + 4 <= extra.byteLength;) {
    const id = data.getUint16(offset, true);
    const length = data.getUint16(offset + 2, true);
    if (offset + 4 + length > extra.byteLength) fail("INVALID_XML");
    if (id === 1) {
      let cursor = offset + 4;
      const read = () => {
        if (cursor + 8 > offset + 4 + length) fail("INVALID_XML");
        const value = Number(data.getBigUint64(cursor, true));
        cursor += 8;
        return value;
      };
      const nextSize = size === UNKNOWN_32 ? read() : size;
      const nextPacked = packedSize === UNKNOWN_32 ? read() : packedSize;
      return { size: nextSize, packedSize: nextPacked };
    }
    offset += 4 + length;
  }
  return { size, packedSize };
}

async function readHeader(reader: ByteReader): Promise<EntryHeader> {
  // Utan fler filhuvuden (slut, eller centralkatalogen) fanns ingen XML-fil.
  if (!(await reader.fill(30))) fail("INVALID_XML");
  const fixed = reader.take(30);
  const data = view(fixed);
  if (data.getUint32(0, true) !== LOCAL_HEADER) fail("INVALID_XML");
  const flags = data.getUint16(6, true);
  const method = data.getUint16(8, true);
  if (flags & 0x0001 || (method !== 0 && method !== 8)) fail("INVALID_XML");
  const nameLength = data.getUint16(26, true);
  const extraLength = data.getUint16(28, true);
  if (!(await reader.fill(nameLength + extraLength))) fail("INVALID_XML");
  const name = Buffer.from(reader.take(nameLength)).toString("latin1");
  const extra = reader.take(extraLength);
  const descriptor = (flags & 0x0008) !== 0;
  const sizes = zip64Sizes(extra, data.getUint32(22, true), data.getUint32(18, true));
  return { name, method, descriptor, crc: data.getUint32(14, true), packedSize: sizes.packedSize, size: sizes.size };
}

interface EntryResult {
  readonly crc: number;
  readonly size: number;
  readonly packedSize: number;
}

/** Räknar uppackade bytes mot gränsen för hela svaret. */
interface Budget { used: number; readonly max: number }

function spend(budget: Budget, bytes: number): void {
  budget.used += bytes;
  if (budget.used > budget.max) fail("RESPONSE_TOO_LARGE");
}

/** Stored: exakt `packedSize` bytes (storleken måste stå i huvudet). */
async function* stored(reader: ByteReader, header: EntryHeader, budget: Budget): AsyncGenerator<Uint8Array, EntryResult> {
  if (header.descriptor && header.packedSize === 0) fail("INVALID_XML");
  let remaining = header.packedSize;
  let crc = 0;
  while (remaining > 0) {
    const chunk = await reader.next(remaining);
    if (!chunk) fail("INVALID_XML");
    remaining -= chunk.byteLength;
    spend(budget, chunk.byteLength);
    crc = crc32(chunk, crc);
    yield chunk;
  }
  return { crc, size: header.packedSize, packedSize: header.packedSize };
}

function waitForEnd(engine: InflateRaw, state: { ended: boolean; error?: Error }): Promise<void> {
  if (state.ended || state.error) return Promise.resolve();
  return new Promise((resolve) => {
    engine.once("end", () => resolve());
    engine.once("error", () => resolve());
  });
}

/**
 * Deflate: bitarna skrivs en i taget till inflate och utdatan lämnas efter varje bit. När deflate-strömmen tar slut mitt i
 * en bit har inflate använt färre bytes än den fått (`bytesWritten`); resten läggs tillbaka för datadeskriptorn.
 */
async function* deflated(reader: ByteReader, budget: Budget): AsyncGenerator<Uint8Array, EntryResult> {
  const engine = createInflateRaw();
  const state: { ended: boolean; error?: Error } = { ended: false };
  const output: Buffer[] = [];
  engine.on("data", (chunk: Buffer) => output.push(chunk));
  engine.on("end", () => { state.ended = true; });
  engine.on("error", (error: Error) => { state.error = error; });
  let fed = 0;
  let size = 0;
  let crc = 0;
  function* drain(): Generator<Uint8Array> {
    while (output.length > 0) {
      const chunk = output.shift()!;
      size += chunk.byteLength;
      spend(budget, chunk.byteLength);
      crc = crc32(chunk, crc);
      yield chunk;
    }
  }
  try {
    while (true) {
      const chunk = await reader.next();
      if (!chunk) {
        // Svaret tog slut: inflate ska då vara klar, annars är filen avkortad.
        engine.end();
        await waitForEnd(engine, state);
        if (state.error) fail("INVALID_XML");
        yield* drain();
        break;
      }
      // Vid ett fel i datan anropas inte alltid skrivningens callback; felet avslutar då väntan.
      await new Promise<void>((resolve) => {
        const done = () => { engine.off("error", done); resolve(); };
        engine.once("error", done);
        engine.write(chunk, done);
      });
      fed += chunk.byteLength;
      if (state.error) fail("INVALID_XML");
      yield* drain();
      const unused = fed - engine.bytesWritten;
      if (unused > 0 || state.ended) {
        await waitForEnd(engine, state);
        if (state.error) fail("INVALID_XML");
        yield* drain();
        reader.unshift(chunk.subarray(chunk.byteLength - unused));
        break;
      }
    }
    return { crc, size, packedSize: engine.bytesWritten };
  } finally {
    engine.removeAllListeners("data");
    engine.on("error", () => undefined);
    engine.destroy();
  }
}

/** Datadeskriptorn: valfri signatur, CRC-32 och storlekar (32 eller 64 bitar; den som stämmer med det lästa gäller). */
async function readDescriptor(reader: ByteReader, result: EntryResult): Promise<{ crc: number; size: number; packedSize: number }> {
  if (!(await reader.fill(12))) fail("INVALID_XML");
  // Läser in så mycket som kan behövas (24 bytes med signatur och 64-bitarsstorlekar) utan att kräva det.
  await reader.fill(24);
  const head = reader.take(4);
  const signed = view(head).getUint32(0, true) === DATA_DESCRIPTOR;
  if (!signed) reader.unshift(head);
  if (!(await reader.fill(12))) fail("INVALID_XML");
  const short = reader.take(12);
  const data = view(short);
  const crc = data.getUint32(0, true);
  const packed32 = data.getUint32(4, true);
  const size32 = data.getUint32(8, true);
  if (packed32 === result.packedSize % 2 ** 32 && size32 === result.size % 2 ** 32 &&
      (result.size < 2 ** 32 && result.packedSize < 2 ** 32)) return { crc, size: size32, packedSize: packed32 };
  if (!(await reader.fill(8))) fail("INVALID_XML");
  const long = view(new Uint8Array([...short.subarray(4), ...reader.take(8)]));
  return { crc, packedSize: Number(long.getBigUint64(0, true)), size: Number(long.getBigUint64(8, true)) };
}

/**
 * Innehållet i zip-filens första `.xml`-fil, bit för bit. Filer före den (andra namn) hoppas över: med känd storlek läses
 * de förbi, en deflate-fil med datadeskriptor packas upp och kastas. Avbryts läsningen (den som läser slutar) läses inget mer.
 */
export async function* unzipFirstXml(source: AsyncIterable<Uint8Array>, limits: UnzipLimits): AsyncGenerator<Uint8Array> {
  const reader = new ByteReader(source[Symbol.asyncIterator]());
  const budget: Budget = { used: 0, max: limits.maxUnpackedBytes };
  while (true) {
    const header = await readHeader(reader);
    const xml = /\.xml$/i.test(header.name);
    if (!header.descriptor && header.size > limits.maxUnpackedBytes) fail("RESPONSE_TOO_LARGE");
    const entry = header.method === 0 ? stored(reader, header, budget) : deflated(reader, budget);
    let result: EntryResult;
    while (true) {
      const next = await entry.next();
      if (next.done) { result = next.value; break; }
      if (xml) yield next.value;
    }
    const expected = header.descriptor ? await readDescriptor(reader, result)
      : { crc: header.crc, size: header.size, packedSize: header.packedSize };
    if (expected.crc !== result.crc || expected.size !== result.size || expected.packedSize !== result.packedSize) fail("INVALID_XML");
    if (xml) return;
  }
}
