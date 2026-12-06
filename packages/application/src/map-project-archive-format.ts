import { createHash } from "node:crypto";
import { createGzip, gunzipSync } from "node:zlib";

/**
 * ADR-0233: filformatet för kartprojektens arkiv i förrådet. En fil är gzip av textrader: första raden ett huvud (JSON) och
 * därefter sidor, var och en en JSON-lista som PostgreSQL skrivit (`jsonb_agg(...)::text`, som aldrig har en rå radbrytning).
 * Sidorna läses tillbaka av PostgreSQL (`jsonb_populate_recordset`) utan att passera JavaScripts tal, så att jsonb-värden,
 * bigint och tider med mikrosekunder kommer tillbaka exakt. Ingen tidsstämpel i gzip-huvudet: samma rader ger samma fil.
 */
export type ArchiveKind = "OBJECTS" | "EDIT" | "PROPOSAL_EDIT";
export interface ArchiveHeader {
  readonly formatVersion: 1;
  readonly kind: ArchiveKind;
  readonly projectId: string;
  /** Antal rader i alla sidor tillsammans. */
  readonly rows: number;
  /** OBJECTS: projektets löpnummer när objekten lästes. */
  readonly seq?: number | undefined;
}

const KINDS: readonly ArchiveKind[] = ["OBJECTS", "EDIT", "PROPOSAL_EDIT"];
const NEWLINE = 0x0a;

/** Packar huvudet och sidorna (strömmat genom gzip, så att texten aldrig behöver finnas i en enda sträng). */
export async function packArchive(header: ArchiveHeader, pages: Iterable<string> | AsyncIterable<string>): Promise<Buffer> {
  const gzip = createGzip({ level: 6 });
  const chunks: Buffer[] = [];
  gzip.on("data", (chunk: Buffer) => chunks.push(chunk));
  const ended = new Promise<void>((resolve, reject) => { gzip.on("end", resolve); gzip.on("error", reject); });
  const write = (text: string) => new Promise<void>((resolve, reject) => gzip.write(text, error => error ? reject(error) : resolve()));
  await write(`${JSON.stringify(header)}\n`);
  for await (const page of pages) {
    if (!page.startsWith("[") || page.includes("\n")) throw new Error("Arkivets sida är inte en JSON-lista på en rad");
    await write(`${page}\n`);
  }
  gzip.end();
  await ended;
  return Buffer.concat(chunks);
}

export interface UnpackedArchive { readonly header: ArchiveHeader; readonly pages: readonly string[] }

/** Packar upp och kontrollerar formen (huvudet, sidorna som listor). Antalet rader prövar den som lägger tillbaka dem. */
export function unpackArchive(bytes: Uint8Array): UnpackedArchive {
  const text = gunzipSync(bytes);
  const lines: string[] = [];
  let start = 0;
  while (start < text.byteLength) {
    const end = text.indexOf(NEWLINE, start);
    if (end < 0) throw new Error("Arkivets fil slutar mitt i en rad");
    lines.push(text.subarray(start, end).toString("utf8"));
    start = end + 1;
  }
  const [first, ...pages] = lines;
  if (first === undefined) throw new Error("Arkivets fil är tom");
  const header = JSON.parse(first) as Partial<ArchiveHeader>;
  if (header.formatVersion !== 1 || !KINDS.includes(header.kind as ArchiveKind) || typeof header.projectId !== "string"
    || !Number.isInteger(header.rows) || (header.rows ?? -1) < 0) {
    throw new Error("Arkivets huvud känns inte igen");
  }
  for (const page of pages) if (!page.startsWith("[")) throw new Error("Arkivets sida är inte en JSON-lista");
  return { header: header as ArchiveHeader, pages };
}

export const sha256Of = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
