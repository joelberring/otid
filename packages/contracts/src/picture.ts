import { z } from "zod";
import { NEWS_REQUEST_MAX_BYTES, newsImageSchema } from "./news";

/**
 * Steg F5 (ADR-0230 tillägg 2026-11-29): en valfri bild på en klubb, ett arrangemang eller ett kartprojekt. Samma gränser,
 * format och kontroller som nyhetsbilderna; bilden beskärs till 4:3 i webbläsaren.
 */
export const PICTURE_OWNER_KINDS = ["club", "event", "map-project"] as const;
export type PictureOwnerKind = (typeof PICTURE_OWNER_KINDS)[number];
/** JSON-anropet med bilden i base64 får vara högst så här stort (som nyheterna). */
export const PICTURE_REQUEST_MAX_BYTES = NEWS_REQUEST_MAX_BYTES;

/** Ny eller bytt bild. `showsFullMap` bara för ett arrangemang: bilden visar hela tävlingskartan. */
export const pictureSaveRequestSchema = z.object({
  formatVersion: z.literal(1),
  image: newsImageSchema,
  showsFullMap: z.boolean().optional()
}).strict();

/** Bildens läge för den som får byta den. `hiddenUntilOver`: bilden döljs för andra än arrangörerna just nu. `automatic`: se nedan. */
export const pictureStateSchema = z.object({
  formatVersion: z.literal(1),
  pictureUrl: z.string().nullable(),
  showsFullMap: z.boolean(),
  hiddenUntilOver: z.boolean(),
  /** Kartprojektet (ADR-0230 tillägg 2026-11-30): bilden är den automatiska, ritad ur kartan (ingen egen bild uppladdad). */
  automatic: z.boolean().optional()
}).strict();
export type PictureState = z.infer<typeof pictureStateSchema>;
