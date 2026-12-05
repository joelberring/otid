-- ADR-0170 tillägg 2026-12-05 (ägaren: avanmälda före anmälningsstoppet stryks, avanmälda efter är återbud som ändå ska
-- betala; «vill inte att de ska synas i resultatlistor»). Bara tillägg: nullbara kolumner.
--
-- race.entry_deadline: «Ordinarie anmälningsstopp» (Inställningar). NULL = förvalet, en vecka före tävlingsdagen kl 23.59 i
-- tävlingens tidszon (räknas i koden, `effectiveEntryDeadline`).
-- entry.withdrawal_kind: varför deltagaren är struken när det beror på en avanmälan: 'STRUCK' (avanmäld före stoppet) eller
-- 'LATE' (återbud: avanmäld efter stoppet, ska betala). Kräver `struck_at`; döljs alltså överallt som en struken.
-- NULL = inte avanmäld (eller struken för hand som förut).
-- entry.withdrawal_seen_at: när O-Tid såg avanmälan (Eventor-uppdateringen eller ej start-beslutet).
-- entry.withdrawal_source: 'EVENTOR' (försvann ur Eventor) eller 'MANUAL' (ej start satt för hand).
-- Värdena står i koden (`ENTRY_WITHDRAWAL_KINDS`/`…_SOURCES` i contracts); databasen kräver bara formen (README).
-- entry.dns_kept_at: «Låt stå som ej start» i panelen Avanmälda före tävlingen; NULL = inte avgjort.
ALTER TABLE race ADD COLUMN IF NOT EXISTS entry_deadline timestamptz;
ALTER TABLE entry ADD COLUMN IF NOT EXISTS withdrawal_kind text
  CONSTRAINT entry_withdrawal_kind_check CHECK (withdrawal_kind ~ '^[A-Z_]{1,20}$');
ALTER TABLE entry ADD COLUMN IF NOT EXISTS withdrawal_seen_at timestamptz;
ALTER TABLE entry ADD COLUMN IF NOT EXISTS withdrawal_source text
  CONSTRAINT entry_withdrawal_source_check CHECK (withdrawal_source ~ '^[A-Z_]{1,20}$');
ALTER TABLE entry ADD COLUMN IF NOT EXISTS dns_kept_at timestamptz;
