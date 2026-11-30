-- ADR-0231: tryckarens länk (tryckläget, steg 1). Arrangören skickar en ögonblicksbild av klara tryckjobb till den som trycker;
-- han öppnar den utan konto med nyckeln (32 slumpade byte, bara sha256 sparas) och en kod på sex siffror (bara hashen sparas),
-- ändrar bara färgerna (CMYK och ljushet per kartfärg och banans färg) och skapar egna PDF:er av ögonblicksbilden.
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
