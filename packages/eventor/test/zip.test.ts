import { readFileSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { EventorAdapterError, eventorClient } from "../src/index";
import { looksLikeZip, unzipFirstXml } from "../src/zip";

/**
 * Löpardatabasen (PLAN.md steg 29, tillägg 2026-12-01): Eventors zippade export packas upp medan den kommer. Testzipparna
 * byggs här med egna huvuden (inga binärfiler i repot).
 */
const KEY = "0123456789abcdef0123456789abcdef";
const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/eventor/${name}`, import.meta.url), "utf8");

interface Entry { name: string; data: Buffer; method?: 0 | 8; descriptor?: boolean; signedDescriptor?: boolean; zip64?: boolean }

function u16(value: number) { const b = Buffer.alloc(2); b.writeUInt16LE(value); return b; }
function u32(value: number) { const b = Buffer.alloc(4); b.writeUInt32LE(value >>> 0); return b; }
function u64(value: number) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(value)); return b; }

/** En zip med lokala huvuden, valfria datadeskriptorer och en (förenklad) centralkatalog på slutet. */
function zip(entries: Entry[], options: { centralDirectory?: boolean } = {}): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    const method = entry.method ?? 8;
    const packed = method === 8 ? deflateRawSync(entry.data) : entry.data;
    const crc = crc32(entry.data);
    const name = Buffer.from(entry.name, "utf8");
    const flags = entry.descriptor ? 0x0008 : 0;
    // Stored med datadeskriptor har ändå storlekarna i huvudet (som Javas ZipOutputStream); annars går slutet inte att hitta.
    const known = !entry.descriptor || method === 0;
    const extra = entry.zip64 ? Buffer.concat([u16(1), u16(16), u64(entry.data.length), u64(packed.length)]) : Buffer.alloc(0);
    const sizes = entry.zip64 ? [u32(0xffffffff), u32(0xffffffff)] : [u32(known ? packed.length : 0), u32(known ? entry.data.length : 0)];
    parts.push(u32(0x04034b50), u16(20), u16(flags), u16(method), u16(0), u16(0), u32(known ? crc : 0), sizes[0]!, sizes[1]!,
      u16(name.length), u16(extra.length), name, extra, packed);
    if (entry.descriptor) {
      if (entry.signedDescriptor !== false) parts.push(u32(0x08074b50));
      parts.push(u32(crc), u32(packed.length), u32(entry.data.length));
    }
  }
  if (options.centralDirectory !== false) parts.push(u32(0x02014b50), Buffer.alloc(42), u32(0x06054b50), Buffer.alloc(18));
  return Buffer.concat(parts);
}

/** Delar bytes i godtyckliga bitar (fast frö, så att testet är upprepbart). */
function pieces(bytes: Buffer, seed: number, max = 97): Uint8Array[] {
  const out: Uint8Array[] = [];
  let state = seed;
  for (let offset = 0; offset < bytes.length;) {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    const size = 1 + (state % max);
    out.push(new Uint8Array(bytes.subarray(offset, offset + size)));
    offset += size;
  }
  return out;
}

async function* source(chunks: Uint8Array[]): AsyncGenerator<Uint8Array> { for (const chunk of chunks) yield chunk; }

async function unzip(chunks: Uint8Array[], maxUnpackedBytes = 10 * 1024 * 1024): Promise<string> {
  const out: Buffer[] = [];
  for await (const chunk of unzipFirstXml(source(chunks), { maxUnpackedBytes })) out.push(Buffer.from(chunk));
  return Buffer.concat(out).toString("utf8");
}

async function code(action: () => Promise<unknown>): Promise<string> {
  try { await action(); } catch (error) { if (error instanceof EventorAdapterError) return error.code; throw error; }
  return "OK";
}

const XML = Buffer.from(fixture("competitors.xml"), "utf8");
const BIG = Buffer.from(`<CompetitorList>${"<Competitor>åäö</Competitor>\n".repeat(20_000)}</CompetitorList>`, "utf8");

describe("zip-läsaren (Eventors zip=true)", () => {
  const variants: [string, Entry][] = [
    ["stored", { name: "competitors.xml", data: XML, method: 0 }],
    ["deflate", { name: "competitors.xml", data: XML }],
    ["deflate med datadeskriptor", { name: "competitors.xml", data: BIG, descriptor: true }],
    ["deflate med datadeskriptor utan signatur", { name: "Competitors.XML", data: BIG, descriptor: true, signedDescriptor: false }],
    ["stored med datadeskriptor", { name: "competitors.xml", data: XML, method: 0, descriptor: true }],
    ["deflate med ZIP64-storlekar", { name: "competitors.xml", data: BIG, zip64: true }]
  ];
  for (const [label, entry] of variants) {
    it(`${label}: samma text oavsett hur svaret delas`, async () => {
      const bytes = zip([entry]);
      expect(looksLikeZip(bytes)).toBe(true);
      expect(await unzip([new Uint8Array(bytes)])).toBe(entry.data.toString("utf8"));
      for (const seed of [1, 7, 42]) expect(await unzip(pieces(bytes, seed))).toBe(entry.data.toString("utf8"));
      expect(await unzip(pieces(bytes, 3, 1))).toBe(entry.data.toString("utf8"));
    });
  }

  it("hoppar över filer före den första .xml-filen och läser inte efter den", async () => {
    const bytes = zip([{ name: "readme.txt", data: Buffer.from("hej") }, { name: "logg.bin", data: BIG, descriptor: true },
      { name: "a.xml", data: XML }, { name: "b.xml", data: Buffer.from("<annan/>") }]);
    expect(await unzip(pieces(bytes, 5, 4096))).toBe(XML.toString("utf8"));
    expect(await unzip([new Uint8Array(zip([{ name: "a.xml", data: XML }], { centralDirectory: false }))])).toBe(XML.toString("utf8"));
  });

  it("trasig, avkortad, fel CRC, krypterad, okänd metod och utan XML-fil ger INVALID_XML", async () => {
    const good = zip([{ name: "a.xml", data: BIG, descriptor: true }]);
    expect(await code(() => unzip([new Uint8Array(good.subarray(0, good.length - 40_000))]))).toBe("INVALID_XML");
    expect(await code(() => unzip([new Uint8Array(good.subarray(0, 20))]))).toBe("INVALID_XML");
    const badCrc = Buffer.from(zip([{ name: "a.xml", data: XML }]));
    badCrc.writeUInt32LE((badCrc.readUInt32LE(14) ^ 1) >>> 0, 14);
    expect(await code(() => unzip([new Uint8Array(badCrc)]))).toBe("INVALID_XML");
    const badDescriptor = Buffer.from(good);
    const at = badDescriptor.lastIndexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]));
    badDescriptor.writeUInt32LE((badDescriptor.readUInt32LE(at + 4) ^ 1) >>> 0, at + 4);
    expect(await code(() => unzip([new Uint8Array(badDescriptor)]))).toBe("INVALID_XML");
    const garbage = Buffer.from(zip([{ name: "a.xml", data: XML }]));
    garbage.fill(0xff, 40, 80);
    expect(await code(() => unzip([new Uint8Array(garbage)]))).toBe("INVALID_XML");
    const encrypted = Buffer.from(zip([{ name: "a.xml", data: XML }]));
    encrypted.writeUInt16LE(1, 6);
    expect(await code(() => unzip([new Uint8Array(encrypted)]))).toBe("INVALID_XML");
    const bzip = Buffer.from(zip([{ name: "a.xml", data: XML }]));
    bzip.writeUInt16LE(12, 8);
    expect(await code(() => unzip([new Uint8Array(bzip)]))).toBe("INVALID_XML");
    expect(await code(() => unzip([new Uint8Array(zip([{ name: "a.txt", data: XML }]))]))).toBe("INVALID_XML");
    const storedUnknown = Buffer.from(zip([{ name: "a.xml", data: XML, method: 0, descriptor: true }]));
    storedUnknown.fill(0, 14, 26);
    expect(await code(() => unzip([new Uint8Array(storedUnknown)]))).toBe("INVALID_XML");
    expect(await code(() => unzip([new Uint8Array(Buffer.from("<CompetitorList/>"))]))).toBe("INVALID_XML");
  });

  it("för stor uppackad fil ger RESPONSE_TOO_LARGE, även när storleken är okänd i huvudet", async () => {
    expect(await code(() => unzip([new Uint8Array(zip([{ name: "a.xml", data: BIG }]))], 100_000))).toBe("RESPONSE_TOO_LARGE");
    expect(await code(() => unzip(pieces(zip([{ name: "a.xml", data: BIG, descriptor: true }]), 9, 4096), 100_000)))
      .toBe("RESPONSE_TOO_LARGE");
  });
});

describe("eventorClient: löparna som zip", () => {
  function client(body: () => BodyInit, type: string | null) {
    const urls: string[] = [];
    const fetch = (async (url: string) => {
      urls.push(url);
      return new Response(body(), { headers: type ? { "content-type": type } : {} });
    }) as unknown as typeof globalThis.fetch;
    return { urls, client: eventorClient({ apiKey: KEY, fetch }) };
  }

  it("packar upp zip-svaret, och godtar okomprimerad XML trots zip=true", async () => {
    const zipped = zip([{ name: "export.xml", data: XML, descriptor: true }]);
    for (const type of ["application/zip", "application/octet-stream", "text/xml", null]) {
      const { client: eventor, urls } = client(() => new Uint8Array(zipped), type);
      const progress: number[] = [];
      expect((await eventor.competitors({ wholeCountry: true }, (count) => progress.push(count))).competitors).toHaveLength(5);
      expect(urls).toEqual(["https://eventor.orientering.se/api/export/cachedcompetitors?includePreselectedClasses=false&zip=true&version=3.0"]);
    }
    const plain = client(() => XML.toString("utf8"), "text/xml; charset=utf-8");
    expect((await plain.client.competitors({ organisationIds: ["9321"] })).competitors).toHaveLength(5);
    const html = client(() => new Uint8Array(zipped), "text/html");
    expect(await code(() => html.client.competitors({ wholeCountry: true }))).toBe("UPSTREAM_UNAVAILABLE");
  });

  it("räknar löparna medan zip-filen packas upp", async () => {
    const rows = Array.from({ length: 2_500 }, (_, index) => `<Competitor><Person><Id>${index + 1}</Id><Name><Family>F${index}</Family>` +
      `<Given>G</Given></Name></Person></Competitor>`).join("");
    const data = Buffer.from(`<?xml version="1.0"?><CompetitorList>${rows}</CompetitorList>`);
    const { client: eventor } = client(() => new Uint8Array(zip([{ name: "a.xml", data, descriptor: true }])), "application/zip");
    const progress: number[] = [];
    expect((await eventor.competitors({ wholeCountry: true }, (count) => progress.push(count))).competitors).toHaveLength(2_500);
    expect(progress).toEqual([1_000, 2_000]);
  });

  it("en trasig zip ger INVALID_XML", async () => {
    const broken = zip([{ name: "a.xml", data: BIG, descriptor: true }]).subarray(0, 500);
    const { client: eventor } = client(() => new Uint8Array(broken), "application/zip");
    expect(await code(() => eventor.competitors({ organisationIds: ["9321"] }))).toBe("INVALID_XML");
  });
});
