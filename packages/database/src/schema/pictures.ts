import { boolean, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { clubs } from "./clubs";
import { events } from "./core";
import { mapProjects } from "./map-projects";
import { bytea } from "./types";

/**
 * Steg F5 (migration 0150): en valfri bild på en klubb, ett arrangemang eller ett kartprojekt (exakt en nyckel satt), beskuren till
 * 4:3. `showsFullMap` bara för arrangemang: bilden syns för andra än arrangörerna först när tävlingen är över.
 */
export const pictures = pgTable("picture", {
  id: uuid("id").primaryKey(),
  clubId: uuid("club_id").references(() => clubs.id),
  eventId: uuid("event_id").references(() => events.id),
  mapProjectId: uuid("map_project_id").references(() => mapProjects.id),
  image: bytea("image").notNull(),
  mediaType: text("media_type").$type<"image/webp" | "image/jpeg" | "image/png">().notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  sha256: text("sha256").notNull(),
  showsFullMap: boolean("shows_full_map").notNull().default(false),
  updatedBy: uuid("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

/**
 * ADR-0230 tillägg 2026-11-30 (migration 0152): kartprojektets automatiska bild, ritad av utskriftsarbetaren när projektet saknar
 * egen bild. `stamp` är kartans läge när den ritades; en karta utan objekt har en rad utan bild.
 */
export const mapProjectAutoPictures = pgTable("map_project_auto_picture", {
  mapProjectId: uuid("map_project_id").primaryKey().references(() => mapProjects.id),
  stamp: text("stamp").notNull(),
  image: bytea("image"),
  mediaType: text("media_type").$type<"image/webp" | "image/png">(),
  width: integer("width"),
  height: integer("height"),
  sha256: text("sha256"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});
