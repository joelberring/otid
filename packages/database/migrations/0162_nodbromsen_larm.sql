-- ADR-0232: larmet när nödbromsen på disken slår till bokförs som en egen sort (DISK_BRAKE) i server_notice och server_notice_log.
-- Bara check-villkoren lättas (ingen data ändras): listan över sorter står i koden (ALERT_KINDS i server-report.ts), och databasen
-- kräver formen, så att nästa nya sort inte behöver en migration (migrations/README.md, Ordning och nummer).
ALTER TABLE server_notice DROP CONSTRAINT IF EXISTS server_notice_kind_check;
ALTER TABLE server_notice ADD CONSTRAINT server_notice_kind_check CHECK (kind ~ '^[A-Z][A-Z_]{0,39}$');
ALTER TABLE server_notice_log DROP CONSTRAINT IF EXISTS server_notice_log_kind_check;
ALTER TABLE server_notice_log ADD CONSTRAINT server_notice_log_kind_check CHECK (kind ~ '^[A-Z][A-Z_]{0,39}$');
