-- Ägaren 2026-12-05 («kolla alla klubbens SPORTident-enheter innan en tävling … ändra status/typ»): klubbens enhetsregister får
-- en status som en ledare sätter: 'IN_USE' (I bruk, förval), 'SPARE' (Reserv) eller 'BROKEN' (Trasig eller ska bytas).
-- Listan över värden står i koden (`CLUB_DEVICE_STATUSES` i contracts) med ett test; databasen kräver bara formen
-- (migrations/README.md). Senast kontrollerad är som förut `last_read_at`/`last_read_by`. Bara tillägg: en kolumn med förval.
ALTER TABLE club_device ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'IN_USE'
  CONSTRAINT club_device_status_check CHECK (status ~ '^[A-Z_]{1,20}$');
