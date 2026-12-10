-- Fel efter Stockholm by Night 2026-12-09: Eventor fakturerar klubbarna efter avgifterna (AssignedFee) i resultatfilen, och
-- O-Tid sparade inga avgifter, så alla klubbar fick 0 kr. Bara tillägg: tre nya, tomma tabeller (index i samma transaktion
-- utan långa lås).
--
-- entry_fee: avgifterna som källan (IOF-anmälningslistan eller Eventor) satt på en anmälan (entry_id) eller ett lag (team_id),
-- i källans ordning (position). kind FEE = AssignedFee, SERVICE = AssignedFee på en ServiceRequest (t.ex. hyrbricka; rader med
-- samma service_index hör till samma tjänst, name NULL = tjänst utan avgift). Belopp i hela ören; en procentavgift har
-- percentage i stället för amount_minor. fee_external_id = Eventors avgifts-id, som skrivs tillbaka i resultatfilen.
-- Raderna för en anmälan byts ut i sin helhet när källan läses in igen.
CREATE TABLE IF NOT EXISTS entry_fee (
  id uuid NOT NULL,
  race_id uuid NOT NULL REFERENCES race (id),
  entry_id uuid REFERENCES entry (id),
  team_id uuid REFERENCES team (id),
  source text NOT NULL,
  position integer NOT NULL,
  kind text NOT NULL,
  fee_external_id text,
  name text,
  amount_minor integer,
  taxable_amount_minor integer,
  percentage double precision,
  currency text,
  late boolean NOT NULL DEFAULT false,
  valid_from timestamp with time zone,
  valid_to timestamp with time zone,
  paid_amount_minor integer,
  service_index integer,
  service_external_id text,
  service_name text,
  service_type text,
  quantity double precision,
  created_at timestamp with time zone NOT NULL,
  CONSTRAINT entry_fee_pkey PRIMARY KEY (id),
  CONSTRAINT entry_fee_owner_check CHECK ((entry_id IS NULL) <> (team_id IS NULL)),
  CONSTRAINT entry_fee_source_check CHECK (source IN ('IOF', 'EVENTOR')),
  CONSTRAINT entry_fee_kind_check CHECK ((kind = 'FEE' AND name IS NOT NULL AND service_index IS NULL) OR
    (kind = 'SERVICE' AND service_index IS NOT NULL AND service_name IS NOT NULL)),
  CONSTRAINT entry_fee_name_check CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT entry_fee_amount_check CHECK (amount_minor IS NULL OR percentage IS NULL)
);
CREATE INDEX IF NOT EXISTS entry_fee_entry_idx ON entry_fee (entry_id, position);
CREATE INDEX IF NOT EXISTS entry_fee_team_idx ON entry_fee (team_id, position);
CREATE INDEX IF NOT EXISTS entry_fee_race_idx ON entry_fee (race_id);

-- class_fee: avgiften för anmälningar som görs i O-Tid (efteranmälan, direktanmälan, självregistrering, ny ur okänd bricka).
-- amount_minor NULL = förvalet (den vanligaste ordinarie avgiften bland klassens Eventor-anmälningar, annars klassens Fee ur
-- importen + tävlingens påslag). imported_* = klassens Fee ur en inläst fil.
CREATE TABLE IF NOT EXISTS class_fee (
  class_id uuid NOT NULL REFERENCES class (id),
  race_id uuid NOT NULL REFERENCES race (id),
  amount_minor integer,
  imported_fee_external_id text,
  imported_name text,
  imported_amount_minor integer,
  updated_at timestamp with time zone NOT NULL,
  CONSTRAINT class_fee_pkey PRIMARY KEY (class_id),
  CONSTRAINT class_fee_amount_check CHECK (amount_minor IS NULL OR amount_minor BETWEEN 0 AND 10000000)
);
CREATE INDEX IF NOT EXISTS class_fee_race_idx ON class_fee (race_id);

-- race_fee_setting: påslag för anmälningar i O-Tid (läggs på klassens förval) och avgift per hyrbricka som O-Tid vet är hyrd
-- (card_assignment.is_rental) när anmälan inte redan har en hyrbricka från Eventor. Ingen rad = 0 kr och SEK.
CREATE TABLE IF NOT EXISTS race_fee_setting (
  race_id uuid NOT NULL REFERENCES race (id),
  late_surcharge_minor integer NOT NULL DEFAULT 0,
  rental_card_fee_minor integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'SEK',
  updated_at timestamp with time zone NOT NULL,
  updated_by_account_id uuid,
  CONSTRAINT race_fee_setting_pkey PRIMARY KEY (race_id),
  CONSTRAINT race_fee_setting_amount_check CHECK (late_surcharge_minor BETWEEN 0 AND 10000000 AND
    rental_card_fee_minor BETWEEN 0 AND 10000000),
  CONSTRAINT race_fee_setting_currency_check CHECK (currency ~ '^[A-Z]{3}$')
);
