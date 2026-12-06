-- Ägaren 2026-12-06 (ADR-0170 tillägg): «Direktanmälan bara så länge det finns kartor kvar». På = en självregistrering godtas
-- bara när klassens bana (och i en gafflad klass någon variant) har en tryckt karta kvar: tryckantalet ur den senaste
-- registrerade utskriften minus löparna som har banan och varianten. Av som förval; bara tillägg.
ALTER TABLE race ADD COLUMN IF NOT EXISTS self_registration_maps_only boolean NOT NULL DEFAULT false;
