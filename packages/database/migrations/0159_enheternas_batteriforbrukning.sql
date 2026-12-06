-- Ägaren 2026-12-06 (första provet med en riktig enhet, BSF9 577769): enhetens batteriförbrukning, systemvärdet 0x34–0x37 (förbrukat i
-- mAs, högsta byten först) vid senaste kontrollen, så att registret kan visa «ca 66 % kvar» med kapaciteten (battery_capacity_raw):
-- kvar = 1 − förbrukat / (kapacitet × 256). Verifierat mot SPORTident Config+ samma dag. NULL = inte läst. Bara tillägg: en nullbar kolumn.
ALTER TABLE club_device ADD COLUMN IF NOT EXISTS battery_used_raw bigint
  CONSTRAINT club_device_battery_used_raw_check CHECK (battery_used_raw BETWEEN 0 AND 4294967295);
