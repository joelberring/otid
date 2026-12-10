/**
 * Databasens schema, uppdelat efter område. Migrationerna i ../migrations är auktoritativa; tabellerna här
 * speglar dem för Drizzle.
 */
export * from "./schema/core";
export * from "./schema/accounts";
export * from "./schema/requests";
export * from "./schema/results";
export * from "./schema/race-day";
export * from "./schema/planning";
export * from "./schema/map-content";
export * from "./schema/course-setting";
export * from "./schema/print";
export * from "./schema/runners";
export * from "./schema/party";
export * from "./schema/groups";
export * from "./schema/clubs";
export * from "./schema/club-planning";
export * from "./schema/map-projects";
export * from "./schema/affiliations";
export * from "./schema/invitations";
export * from "./schema/server";
export * from "./schema/oauth";
export * from "./schema/bingo";
export * from "./schema/mastermind";
export * from "./schema/news";
export * from "./schema/pictures";
export * from "./schema/public-map-catalog";
export * from "./schema/fees";
