import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { worldFileImageSize, type MapGeoreference } from "@o-tid/map-file";
import { drawWorldFileImage, worldFileReadme, worldFileStem, worldFileTiles, worldFileZip } from "./course-setting-world-file";

const georeference: MapGeoreference = {
  scale: 10000, crs: { kind: "EPSG", code: 3006 }, refPoint: { easting: 675000, northing: 6580000 }, mapRefPoint: { x: 0, y: 0 },
  grivationDegrees: 0, combinedScaleFactor: 1
};
const size = worldFileImageSize({ minX: 0, minY: 0, maxX: 120, maxY: 100 }, 200)!;

describe("banläggningens karta som bild med världsfil", () => {
  it("delar bilden i rutor som Workern orkar och som täcker hela bilden en gång", () => {
    const tiles = worldFileTiles(9000, 5000, 4096);
    expect(tiles).toHaveLength(6);
    expect(tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0)).toBe(9000 * 5000);
    expect(tiles.every(tile => tile.width <= 4096 && tile.height <= 4096)).toBe(true);
  });

  it("ritar varje ruta på sin plats med rätt utsnitt av kartan", async () => {
    const drawn: { x: number; y: number }[] = [];
    const context = { fillStyle: "", fillRect: () => undefined, drawImage: (_image: unknown, x: number, y: number) => { drawn.push({ x, y }); } };
    const requests: { origin: { x: number; y: number }; width: number }[] = [];
    const big = { ...size, width: 5000, height: 4200 };
    await drawWorldFileImage(context as unknown as CanvasRenderingContext2D, big, async request => {
      requests.push(request);
      return { close: () => undefined } as unknown as ImageBitmap;
    });
    expect(drawn).toEqual([{ x: 0, y: 0 }, { x: 4096, y: 0 }, { x: 0, y: 4096 }, { x: 4096, y: 4096 }]);
    // Rutan till höger börjar 4096 px in i kartan, rutan nedanför 4096 px ned (y uppåt i kartan).
    expect(requests[1]!.origin.x).toBeCloseTo(big.origin.x + 4096 / big.pxPerMm, 9);
    expect(requests[2]!.origin.y).toBeCloseTo(big.origin.y - 4096 / big.pxPerMm, 9);
    expect(requests[1]!.width).toBe(5000 - 4096);
  });

  it("zip med bild, världsfil med samma namnstam och läsmig med EPSG", async () => {
    const stem = worldFileStem("Skogen 2026.ocd", size.dpi);
    expect(stem).toBe("Skogen 2026-200dpi");
    expect(worldFileStem(undefined, 150)).toBe("karta-150dpi");
    const zip = await worldFileZip({ image: new Blob([new Uint8Array([1, 2, 3])]), format: "png", stem, georeference, size });
    expect(zip.fileName).toBe("Skogen 2026-200dpi.zip");
    const files = unzipSync(zip.bytes);
    expect(Object.keys(files).sort()).toEqual(["Skogen 2026-200dpi-lasmig.txt", "Skogen 2026-200dpi.pgw", "Skogen 2026-200dpi.png"]);
    const world = new TextDecoder().decode(files["Skogen 2026-200dpi.pgw"]).trim().split(/\r\n/);
    expect(world).toHaveLength(6);
    expect(Number(world[0])).toBeCloseTo(1.27, 9);
    expect(new TextDecoder().decode(files["Skogen 2026-200dpi-lasmig.txt"])).toContain("EPSG:3006 (SWEREF 99 TM)");
  });

  it("läsmig säger till när koordinatsystemet är okänt", () => {
    const text = worldFileReadme({ georeference: { ...georeference, crs: { kind: "UNKNOWN", description: "lokalt" } }, size,
      imageName: "a.jpg", worldName: "a.jgw" });
    expect(text).toContain("okänt / unknown: lokalt");
    expect(text).toContain("a.jgw");
  });
});
