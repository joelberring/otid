import { z } from "zod";
import { uuidSchema as uuid } from "./ids";
import { selfRegistrationCardSchema } from "./self-registration";

/**
 * Ägaren 2026-12-06 (inför Stockholm by Night): «anmäl pinnbyte» på den publika tävlingssidan. Löparen skriver namn och den nya
 * brickan (klubb, klass, nuvarande bricka och ett kort meddelande är valfria); sekretariatet får en lista med önskningar som går
 * igenom för hand och bockas av. Inget ändras automatiskt på löparen. Bara när administratören slagit på «Löpare kan anmäla
 * brickbyte på tävlingssidan», tävlingen är publicerad (och inte dold) och fram till och med tävlingsdagen.
 */
const instant = z.iso.datetime({ offset: true });

export const CARD_CHANGE_WISH_NAME_MAX = 120;
export const CARD_CHANGE_WISH_CLUB_MAX = 80;
export const CARD_CHANGE_WISH_MESSAGE_MAX = 300;

export const cardChangeWishRequestSchema = z.object({
  formatVersion: z.literal(1),
  name: z.string().max(400),
  club: z.string().max(400).nullable().optional(),
  classId: uuid.nullable().optional(),
  /** Nuvarande bricka (valfri); tom sträng räknas som ingen. */
  currentCardNumber: z.union([selfRegistrationCardSchema, z.literal("")]).nullable().optional(),
  newCardNumber: selfRegistrationCardSchema,
  message: z.string().max(1000).nullable().optional(),
  /** Fälla mot robotar: ett dolt fält som en människa lämnar tomt. */
  website: z.string().max(200).optional()
}).strict();

export const cardChangeWishFields = ["name", "club", "classId", "currentCardNumber", "newCardNumber", "message"] as const;
export type CardChangeWishField = (typeof cardChangeWishFields)[number];

/** Kvittot: bara det löparen själv skrev om brickan. */
export const cardChangeWishResponseSchema = z.object({
  formatVersion: z.literal(1),
  newCardNumber: selfRegistrationCardSchema
}).strict();
export type CardChangeWishResponse = z.infer<typeof cardChangeWishResponseSchema>;

export const cardChangeWishErrorCodes = ["INVALID_REQUEST", "NOT_FOUND", "CLOSED", "RATE_LIMITED", "FORBIDDEN", "INTERNAL_ERROR"] as const;
export type CardChangeWishErrorCode = (typeof cardChangeWishErrorCodes)[number];
export const cardChangeWishErrorResponseSchema = z.object({
  formatVersion: z.literal(1),
  error: z.enum(cardChangeWishErrorCodes),
  fields: z.array(z.enum(cardChangeWishFields)).max(6).optional()
}).strict();

/** Om formuläret visas på tävlingssidan, och klasserna att välja bland. */
export const cardChangeWishInfoSchema = z.object({
  open: z.boolean(),
  classes: z.array(z.object({ id: uuid, name: z.string().min(1).max(160) }).strict()).max(1000)
}).strict();
export type CardChangeWishInfo = z.infer<typeof cardChangeWishInfoSchema>;

/** En deltagare som O-Tid tror att önskan gäller: samma nuvarande bricka eller samma namn. */
export const cardChangeWishMatchSchema = z.object({
  entryId: uuid,
  name: z.string().min(1).max(330),
  className: z.string().min(1).max(160).nullable(),
  cardNumber: z.string().min(1).max(32).nullable(),
  by: z.enum(["CARD", "NAME"])
}).strict();

export const cardChangeWishSchema = z.object({
  id: uuid,
  createdAt: instant,
  name: z.string().min(1).max(CARD_CHANGE_WISH_NAME_MAX),
  club: z.string().min(1).max(CARD_CHANGE_WISH_CLUB_MAX).nullable(),
  className: z.string().min(1).max(160).nullable(),
  currentCardNumber: selfRegistrationCardSchema.nullable(),
  newCardNumber: selfRegistrationCardSchema,
  message: z.string().min(1).max(CARD_CHANGE_WISH_MESSAGE_MAX).nullable(),
  done: z.object({ at: instant, byName: z.string().min(1).max(200).nullable() }).strict().nullable(),
  matches: z.array(cardChangeWishMatchSchema).max(5)
}).strict();
export type CardChangeWish = z.infer<typeof cardChangeWishSchema>;

/** Arbetsytans lista: nya överst (senaste först), klara sist. */
export const cardChangeWishesResponseSchema = z.object({
  formatVersion: z.literal(1),
  raceId: uuid,
  timeZone: z.string().min(1).max(100),
  enabled: z.boolean(),
  wishes: z.array(cardChangeWishSchema).max(2000)
}).strict();
export type CardChangeWishesResponse = z.infer<typeof cardChangeWishesResponseSchema>;

/** «Klar» (done = true) eller «Ångra» (done = false). Samma värde igen ändrar inget. */
export const cardChangeWishDoneRequestSchema = z.object({
  formatVersion: z.literal(1),
  wishId: uuid,
  done: z.boolean()
}).strict();
export type CardChangeWishDoneRequest = z.infer<typeof cardChangeWishDoneRequestSchema>;

export const cardChangeWishDoneResponseSchema = z.object({
  formatVersion: z.literal(1),
  raceId: uuid,
  wishId: uuid,
  done: z.object({ at: instant, byName: z.string().min(1).max(200).nullable() }).strict().nullable()
}).strict();
export type CardChangeWishDoneResponse = z.infer<typeof cardChangeWishDoneResponseSchema>;
