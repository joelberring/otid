/**
 * Steg F5 (docs/form.md «Bilder»): beskärningen vid uppladdning. Bilden beskärs alltid till 4:3 (listornas format). Ren
 * matematik utan DOM, så att den går att testa: utsnittet i bildens pixlar ur zoom och mittpunkt, och flytten när man drar.
 */
export interface Crop { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface CropView { readonly zoom: number; readonly centerX: number; readonly centerY: number }

/** Längsta sida på den sparade bilden: kartprojektets sida visar den som störst cirka 300 px bred, så det räcker för skarpa skärmar. */
export const PICTURE_MAX_WIDTH = 960;
export const PICTURE_MAX_ZOOM = 6;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Utgångsläget: hela bildens mitt, så stort 4:3-utsnitt som ryms. */
export const initialCropView = (width: number, height: number): CropView => ({ zoom: 1, centerX: width / 2, centerY: height / 2 });

/** Utsnittet (4:3) i bildens pixlar; mittpunkten flyttas så att utsnittet alltid ligger inne i bilden. */
export function cropOf(width: number, height: number, view: CropView): Crop {
  const zoom = clamp(view.zoom, 1, PICTURE_MAX_ZOOM);
  const fullWidth = Math.min(width, height * 4 / 3);
  const cropWidth = fullWidth / zoom, cropHeight = cropWidth * 3 / 4;
  const x = clamp(view.centerX - cropWidth / 2, 0, width - cropWidth);
  const y = clamp(view.centerY - cropHeight / 2, 0, height - cropHeight);
  return { x, y, width: cropWidth, height: cropHeight };
}

/** Läget efter en flytt på `dx`, `dy` skärmpunkter i en förhandsvisning som är `previewWidth` punkter bred. */
export function panned(width: number, height: number, view: CropView, dx: number, dy: number, previewWidth: number): CropView {
  const crop = cropOf(width, height, view);
  const scale = crop.width / Math.max(1, previewWidth);
  const moved = { ...view, centerX: crop.x + crop.width / 2 - dx * scale, centerY: crop.y + crop.height / 2 - dy * scale };
  const next = cropOf(width, height, moved);
  return { zoom: moved.zoom, centerX: next.x + next.width / 2, centerY: next.y + next.height / 2 };
}

/** Den sparade bildens mått: 4:3 i hela pixlar (bredden delbar med fyra), högst `PICTURE_MAX_WIDTH`, aldrig uppskalad. */
export function outputSize(crop: Crop): { width: number; height: number } {
  const width = Math.max(4, Math.floor(Math.min(PICTURE_MAX_WIDTH, crop.width) / 4) * 4);
  return { width, height: width * 3 / 4 };
}
