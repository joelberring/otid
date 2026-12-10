import { sql, type SQL } from "drizzle-orm";

/**
 * Tabellerna i säkerhetskopian (ADR-0187) i den ordning de läses in: en tabell kommer efter dem den har en icke uppskjutbar
 * främmande nyckel till (integrationstestet `aterstallning` jämför med databasens katalog). `scope` väljer tävlingens rader.
 * Varje tabell med `race_id` finns antingen här eller i `RACE_BACKUP_EXCLUDED_TABLES`, så att en ny tabell kräver ett beslut.
 */
export interface BackupTable {
  name: string;
  scope: (raceId: string, eventId: string) => SQL;
  /** Kolumner som aldrig skrivs i kopian (hemligheter, serverns egna värden). */
  omit?: readonly string[];
  /** Kolumner vars innehåll följer med orört: id inuti dem byts inte (råa avläsningar och inlästa filer). */
  verbatim?: readonly string[];
  /**
   * ADR-0189: binärkolumner vars innehåll kan ligga i `map_content` (referensen i den andra kolumnen, som aldrig skrivs i kopian).
   * Kopian har alltid innehållet som fil, som förut; återställningen lägger det i lagret igen.
   */
  stored?: Readonly<Record<string, string>>;
}

const byRace = (raceId: string) => sql`t.race_id = ${raceId}`;
const raceTable = (name: string, extra: Partial<BackupTable> = {}): BackupTable => ({ name, scope: byRace, ...extra });
const courseVersionsOf = (raceId: string) => sql`(select v.id from course_version v join course c on c.id = v.course_id where c.race_id = ${raceId})`;

export const RACE_BACKUP_TABLES: readonly BackupTable[] = [
  // Den nya tävlingen får egen kort adress och är opublicerad tills arrangören publicerar den.
  { name: "event", scope: (_raceId, eventId) => sql`t.id = ${eventId}` },
  // Översynen 2026-11-29 (B13): arrangemangets bild (steg F5) sitter på arrangemanget och följer med som fil i kopian.
  { name: "picture", scope: (_raceId, eventId) => sql`t.event_id = ${eventId}` },
  { name: "race", scope: raceId => sql`t.id = ${raceId}`, omit: ["short_code", "last_backup_at"] },
  raceTable("control"),
  raceTable("course"),
  { name: "course_version", scope: raceId => sql`t.course_id in (select id from course where race_id = ${raceId})` },
  { name: "course_control", scope: raceId => sql`t.course_version_id in ${courseVersionsOf(raceId)}` },
  { name: "course_variant", scope: raceId => sql`t.course_version_id in ${courseVersionsOf(raceId)}` },
  { name: "course_variant_control", scope: raceId => sql`t.course_variant_id in (select id from course_variant
    where course_version_id in ${courseVersionsOf(raceId)})` },
  raceTable("class"),
  raceTable("relay_leg"),
  raceTable("team"),
  raceTable("entry"),
  raceTable("card_assignment"),
  // Migration 0163: avgifterna till resultatfilen (Eventor fakturerar efter dem) och inställningarna för avgifter i O-Tid.
  raceTable("entry_fee"),
  raceTable("class_fee"),
  raceTable("race_fee_setting"),
  raceTable("start_draw_request"),
  raceTable("start_draw_class"),
  { name: "start_draw_slot", scope: raceId => sql`(t.draw_id, t.class_id) in (select draw_id, class_id from start_draw_class
    where race_id = ${raceId})` },
  raceTable("start_list_publication"),
  raceTable("race_station_correction"),
  raceTable("raw_device_message", { verbatim: ["raw_payload"] }),
  { name: "device_ingest_outcome", scope: raceId => sql`t.raw_message_id in (select id from raw_device_message where race_id = ${raceId})` },
  raceTable("card_readout"),
  raceTable("readout_registration"),
  raceTable("start_checkin_device"),
  raceTable("start_checkin_operation"),
  raceTable("start_checkin_revision"),
  raceTable("shortened_course_class_transfer"),
  raceTable("result_revision"),
  raceTable("shortened_course_class_transfer_item"),
  raceTable("start_checkin_dns_decision"),
  raceTable("start_checkin_dns_withdrawal"),
  raceTable("start_checkin_conflict_review"),
  raceTable("start_checkin_conflict_review_item"),
  raceTable("unknown_readout_resolution"),
  // Ägaren 2026-12-09 (migration 0162): avfärdade okända avläsningar följer med; utan dem blir de okända igen.
  raceTable("unknown_readout_dismissal"),
  raceTable("result_finalization"),
  raceTable("class_result_recalculation"),
  raceTable("class_result_recalculation_item"),
  raceTable("result_recalculation_request"),
  raceTable("class_capacity_change_request"),
  raceTable("class_edit_request"),
  raceTable("course_edit_request"),
  raceTable("course_variant_assignment_request"),
  raceTable("entry_card_change_request"),
  raceTable("entry_card_rental_change"),
  raceTable("entry_card_rental_return_change"),
  raceTable("entry_card_rental_reuse_request"),
  raceTable("entry_class_change_request"),
  raceTable("entry_identity_change_request"),
  raceTable("entry_registration_request"),
  raceTable("entry_start_time_change_request"),
  raceTable("entry_transfer_request"),
  raceTable("import_file", { verbatim: ["original_xml"] }),
  raceTable("iof_import_request"),
  raceTable("manual_class_create_request"),
  raceTable("manual_course_class_create_request"),
  raceTable("race_settings_request"),
  raceTable("relay_request"),
  raceTable("rogaining_change_request"),
  raceTable("source_snapshot", { verbatim: ["original_xml"] }),
  raceTable("race_radio_link"),
  raceTable("race_radio_control"),
  raceTable("radio_punch"),
  raceTable("race_map", { omit: ["content_sha256"], stored: { image: "content_sha256" } }),
  raceTable("race_map_source", { omit: ["content_sha256"], stored: { file: "content_sha256" } }),
  raceTable("race_map_agreement"),
  raceTable("race_route_choice"),
  raceTable("participant_route"),
  raceTable("map_print"),
  raceTable("course_setting", { verbatim: ["original_ppen"] }),
  raceTable("course_setting_revision"),
  raceTable("course_setting_change"),
  raceTable("course_setting_grant"),
  raceTable("course_setting_note"),
  raceTable("course_setting_note_reply"),
  // ADR-0214 beslut 9: tidigare texter för redigerade notiser och svar.
  raceTable("course_setting_note_edit"),
  raceTable("course_setting_suggestion"),
  raceTable("course_setting_inspection"),
  raceTable("party_setting"),
  raceTable("party_item"),
  raceTable("party_item_price"),
  raceTable("party_guest"),
  raceTable("party_desk_event"),
  raceTable("party_purchase_void"),
  raceTable("party_presence_void"),
  raceTable("party_logo"),
  // Ägaren 2026-11-10 (migration 0111): utskrifternas sparade PDF:er.
  raceTable("race_print_file"),
  // Eventor: vilken tävling och klubb, aldrig den krypterade nyckeln. Arrangören klistrar in nyckeln igen.
  raceTable("race_eventor_link", { omit: ["key_id", "iv", "tag", "ciphertext"] }),
  raceTable("audit_event")
];

/**
 * Tävlingens tabeller som inte följer med, och varför:
 * - `race_copy_request`: kvittot för en kopia av en annan tävling,
 * - `public_result_update_event`: tekniska väckningar av resultatströmmen (skapas igen när resultaten läses in),
 * - `course_setting_print_job`: PDF:er för tryck (sparas 7 dagar, görs om från banläggningen),
 * - `user_account_event_creation_request`: kontots kvitto när tävlingen skapades,
 * - `race_restore_request`: kvittot för en återställning (den nya tävlingen får ett eget).
 * - `race_person_invitation` (ADR-0188 beslut 6): behörigheter som väntar på att någon loggar in med adressen; de gäller
 *   tävlingen som den var och ges på nytt i den återställda.
 * - `race_organiser` (ADR-0209): arrangörsklubben pekar på klubblistan, som inte följer med; den väljs igen,
 * - `race_club_archive` (ADR-0209): att tävlingen ligger i ett klubbarkiv hör till klubben, inte till tävlingen.
 * - `race_club_archive_auto` (migration 0113): rutan "Lägg i klubbarkivet när träningen är klar" och spärren hör till
 *   klubbarkivet; en återställd tävling får förvalet igen.
 * - `course_setting_map_link` (ADR-0214): länken till kartritaren gäller tävlingen som den var; kartritarens svar följer med.
 * - `course_setting_print_link` (ADR-0231): tryckarens länk och hans färger gäller tävlingen som den var (och har en kopia av
 *   tryckjobben, som inte heller följer med).
 * - `map_project_job` (migration 0101): AI-kopplingens tillfälliga kartjobb (rensas efter en timme).
 * - `club_plan_session` (ADR-0221): klubbens terminsplan pekar på tävlingen som skapades ur planen; planen hör till klubben.
 * - `race_map_project_link` (migration 0117): vilket kartprojekt kartfilen kom ur; projektet följer inte med, kartfilen gör det.
 * - `bingo_race` och `bingo_runner` (ADR-0225): bingon med telefonen slås på igen i den återställda tävlingen; löparnas namn och
 *   spår är personuppgifter för en dag och följer aldrig med.
 * - `mastermind_race` och `mastermind_game` (ADR-0228): spelen och lagens namn hör till träningsdagen och följer inte med.
 * - `account_race_visit` (migration 0149): kontots egen markering «senast öppnad» för Fortsätt där du var; den hör till kontot
 *   (nyckeln till loppet tar bort den med loppet, migration 0151) och den återställda tävlingen får en ny när den öppnas.
 * - `card_change_wish` (migration 0160): önskade brickbyten från tävlingssidan gäller tävlingsdagen; namnen hör inte till någon
 *   deltagare och följer inte med.
 * Konton, lösenord, sessioner, behörigheternas journal och träningsgrupper har ingen `race_id` och följer inte heller med;
 * behörigheterna följer med som e-postadresser (`personer.json`).
 */
export const RACE_BACKUP_EXCLUDED_TABLES: readonly string[] = [
  "race_copy_request", "public_result_update_event", "course_setting_print_job", "user_account_event_creation_request",
  "race_restore_request", "race_person_invitation", "race_organiser", "race_club_archive", "race_club_archive_auto", "course_setting_map_link",
  "course_setting_print_link", "map_project_job", "club_plan_session", "race_map_project_link", "bingo_race", "bingo_runner",
  "mastermind_race", "mastermind_game", "account_race_visit", "card_change_wish"
];

/** Kolumner som töms vid återställningen: de pekar på sådant som inte följer med (träningsgruppen och dess kartor). */
export const RACE_RESTORE_CLEARED: Readonly<Record<string, readonly string[]>> = {
  event: ["training_group_id", "training_group_series_id"],
  race_map_agreement: ["source_map_id"]
};
