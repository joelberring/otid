-- Ägaren 2026-12-06 (inför Stockholm by Night): «anmäl pinnbyte» på den publika tävlingssidan, «så får sekretariatet en lista
-- med önskningar som man sen går igenom manuellt och bockar av». Inget ändras automatiskt på löparen.
--
-- race.card_change_wishes: tävlingens val «Löpare kan anmäla brickbyte på tävlingssidan» (Inställningar), av som förval.
-- card_change_wish: en önskan. Namn (fritt), klubb, klass, nuvarande bricka (valfria), ny bricka (krävs) och ett kort meddelande.
-- Ingen IP-adress sparas (spärren per IP ligger hashad i account_request_throttle). `done_at`/`done_by_account_id`: «Klar» i
-- arbetsytan; NULL = ny. Kontot har ingen främmande nyckel (som `paid_on_site_by_account_id`): ett borttaget konto lämnar bara
-- ett id utan namn. Klassen har ON DELETE SET NULL, så att en borttagen klass inte tar önskan med sig; tävlingens nyckel gör att
-- borttagningen av tävlingen (`purgeRows`) tar önskningarna. Bara tillägg: en boolean med förval och en ny, tom tabell.
ALTER TABLE race ADD COLUMN IF NOT EXISTS card_change_wishes boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS card_change_wish (
  id uuid NOT NULL,
  race_id uuid NOT NULL REFERENCES race (id),
  name text NOT NULL,
  club text,
  class_id uuid REFERENCES class (id) ON DELETE SET NULL,
  current_card_number text,
  new_card_number text NOT NULL,
  message text,
  created_at timestamp with time zone NOT NULL,
  done_at timestamp with time zone,
  done_by_account_id uuid,
  CONSTRAINT card_change_wish_pkey PRIMARY KEY (id),
  CONSTRAINT card_change_wish_name_check CHECK (char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT card_change_wish_club_check CHECK (club IS NULL OR char_length(club) BETWEEN 1 AND 80),
  CONSTRAINT card_change_wish_current_card_check CHECK (current_card_number IS NULL OR current_card_number ~ '^[1-9][0-9]{0,6}$'),
  CONSTRAINT card_change_wish_new_card_check CHECK (new_card_number ~ '^[1-9][0-9]{0,6}$'),
  CONSTRAINT card_change_wish_message_check CHECK (message IS NULL OR char_length(message) BETWEEN 1 AND 300),
  CONSTRAINT card_change_wish_done_check CHECK ((done_at IS NULL) = (done_by_account_id IS NULL))
);
-- Ny och tom tabell: indexet byggs i samma transaktion utan långa lås.
CREATE INDEX IF NOT EXISTS card_change_wish_race_idx ON card_change_wish (race_id, created_at);
