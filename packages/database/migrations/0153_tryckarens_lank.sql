-- ADR-0231: tryckarens länk (tryckläget, steg 1). Arrangören skickar en ögonblicksbild av klara tryckjobb till den som trycker;
-- han öppnar den utan konto med nyckeln (32 slumpade byte, bara sha256 sparas) och en kod på sex siffror (bara hashen sparas),
-- ändrar bara färgerna (CMYK och ljushet per kartfärg och banans färg) och kartsymbolernas mått (`symbols`: kartans symboler
-- med måtten i filen, som arrangörens webbläsare läste dem) och skapar egna PDF:er av ögonblicksbilden.
--
-- Bara tillägg: en ny tabell, en kolumn som får vara tom i course_setting_print_job och ett nytt värde i journalens aktörer.
-- Ingen IP-adress eller webbläsare sparas, bara när länken senast öppnades.
ALTER TYPE audit_actor_kind ADD VALUE IF NOT EXISTS 'COURSE_SETTING_PRINT_LINK';

CREATE TABLE IF NOT EXISTS course_setting_print_link (
  id uuid NOT NULL,
  race_id uuid NOT NULL REFERENCES race (id),
  token_hash text NOT NULL,
  code_hash text NOT NULL,
  failed_codes integer NOT NULL DEFAULT 0,
  recipient text NOT NULL DEFAULT '',
  created_by uuid NOT NULL,
  created_at timestamp with time zone NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  revoked_at timestamp with time zone,
  revoked_by uuid,
  last_opened_at timestamp with time zone,
  items jsonb NOT NULL,
  colors jsonb NOT NULL,
  symbols jsonb NOT NULL DEFAULT '[]',
  base_profile jsonb NOT NULL,
  profile jsonb,
  profile_updated_at timestamp with time zone,
  CONSTRAINT course_setting_print_link_pkey PRIMARY KEY (id),
  CONSTRAINT course_setting_print_link_token_hash_key UNIQUE (token_hash),
  CONSTRAINT course_setting_print_link_token_hash_check CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT course_setting_print_link_code_hash_check CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT course_setting_print_link_failed_check CHECK (failed_codes >= 0),
  CONSTRAINT course_setting_print_link_recipient_check CHECK (char_length(recipient) <= 200),
  CONSTRAINT course_setting_print_link_expiry_check CHECK (expires_at > created_at)
);
-- Ny och tom tabell: indexen byggs i samma transaktion utan långa lås. Högst en länk som inte är avstängd per tävling.
CREATE UNIQUE INDEX IF NOT EXISTS course_setting_print_link_open_idx ON course_setting_print_link (race_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS course_setting_print_link_race_idx ON course_setting_print_link (race_id, created_at);

-- Tryckarens PDF:er ligger i samma kö som arrangörens, med länkens id. Kolumnen får vara tom (arrangörens jobb); tabellen är
-- liten (PDF:erna rensas efter sju dagar), så den främmande nyckeln och indexet tar inga långa lås.
ALTER TABLE course_setting_print_job ADD COLUMN IF NOT EXISTS print_link_id uuid REFERENCES course_setting_print_link (id);
CREATE INDEX IF NOT EXISTS course_setting_print_job_print_link_idx ON course_setting_print_job (print_link_id) WHERE print_link_id IS NOT NULL;

-- Tillägg samma dag: tryckarens sparade profiler. Ägaren är arrangemangets klubb (arrangörsklubben i race_organiser kopplad till
-- en klubb i club_setting) om det finns en, annars kontot som skapade länken; exakt en av dem är satt. `data` är tryckarens
-- justeringar (banans CMYK, per kartfärg nummer, namn, CMYK och ljushet, och senare `symbols`), som servern bygger. Namnet är unikt
-- per ägare. Profilen följer inte med tävlingen (ingen race_id) och tas bort med klubben eller kontot (de främmande nycklarna).
CREATE TABLE IF NOT EXISTS print_link_profile (
  id uuid NOT NULL,
  club_id uuid REFERENCES club (id),
  account_id uuid REFERENCES user_account (id),
  name text NOT NULL,
  data jsonb NOT NULL,
  created_via_link_id uuid REFERENCES course_setting_print_link (id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL,
  updated_at timestamp with time zone NOT NULL,
  CONSTRAINT print_link_profile_pkey PRIMARY KEY (id),
  CONSTRAINT print_link_profile_owner_check CHECK (num_nonnulls(club_id, account_id) = 1),
  CONSTRAINT print_link_profile_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX IF NOT EXISTS print_link_profile_club_name_uidx ON print_link_profile (club_id, lower(name)) WHERE club_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS print_link_profile_account_name_uidx ON print_link_profile (account_id, lower(name)) WHERE account_id IS NOT NULL;
