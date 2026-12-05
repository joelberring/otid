-- Ägaren 2026-12-05 («kolla alla klubbens SPORTident-enheter innan en tävling … ändra status/typ»): klubbens enhetsregister får
-- en status som en ledare sätter: 'IN_USE' (I bruk, förval), 'SPARE' (Reserv) eller 'BROKEN' (Trasig eller ska bytas).
-- Listan över värden står i koden (`CLUB_DEVICE_STATUSES` i contracts) med ett test; databasen kräver bara formen
-- (migrations/README.md). Senast kontrollerad är som förut `last_read_at`/`last_read_by`.
-- Ägaren 2026-12-05 (tillägg): enhetens aktiva tid i minuter (systemvärdet 0x7E–0x7F) vid senaste kontrollen; NULL = inte läst.
-- AIR+ syns i läget (`mode` 0x12–0x15). Bara tillägg: en kolumn med förval och en nullbar kolumn.
ALTER TABLE club_device ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'IN_USE'
  CONSTRAINT club_device_status_check CHECK (status ~ '^[A-Z_]{1,20}$');
ALTER TABLE club_device ADD COLUMN IF NOT EXISTS active_minutes integer
  CONSTRAINT club_device_active_minutes_check CHECK (active_minutes BETWEEN 0 AND 65535);
