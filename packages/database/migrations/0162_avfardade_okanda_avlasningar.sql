-- Ägaren efter Stockholm by Night 2026-12-09: «jag har okända brickor som folk har provanmält. dessa ska inte koppla till några
-- löpare men det går inte att godkänna resultatet om dessa ligger kvar». En okänd avläsning kan avfärdas («Inte en löpare»):
-- den visas inte bland okända brickor och räknas inte vid fastställandet. Ångra sätter undone_at (vem och när); en ny
-- avfärdan blir en ny rad. Avläsningen ändras aldrig. Bara tillägg: en ny, tom tabell (index i samma transaktion utan långa lås).
CREATE TABLE IF NOT EXISTS unknown_readout_dismissal (
  id uuid NOT NULL,
  race_id uuid NOT NULL REFERENCES race (id),
  readout_id uuid NOT NULL REFERENCES card_readout (id),
  card_number text NOT NULL,
  dismissed_at timestamp with time zone NOT NULL,
  dismissed_by_account_id uuid NOT NULL,
  undone_at timestamp with time zone,
  undone_by_account_id uuid,
  CONSTRAINT unknown_readout_dismissal_pkey PRIMARY KEY (id),
  CONSTRAINT unknown_readout_dismissal_undone_check CHECK ((undone_at IS NULL) = (undone_by_account_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS unknown_readout_dismissal_active_uidx ON unknown_readout_dismissal (readout_id) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS unknown_readout_dismissal_race_idx ON unknown_readout_dismissal (race_id, dismissed_at);
