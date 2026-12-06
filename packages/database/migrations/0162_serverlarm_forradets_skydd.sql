-- ADR-0229 tillägg 2026-12-06 («Skydd för förrådet»): larmet för förrådets skydd (versionerna i bucketen och kopian utanför servern)
-- bokförs som en egen sort, STORE_PROTECTION. Bara check-villkoren utvidgas (en lättnad, ingen data ändras).
ALTER TABLE server_notice DROP CONSTRAINT IF EXISTS server_notice_kind_check;
ALTER TABLE server_notice ADD CONSTRAINT server_notice_kind_check CHECK (kind IN ('WEEKLY_REPORT', 'DISK', 'MAP_QUOTA', 'BACKUP', 'HEALTH', 'MEMORY', 'STORE', 'STORE_PROTECTION', 'GEO'));
ALTER TABLE server_notice_log DROP CONSTRAINT IF EXISTS server_notice_log_kind_check;
ALTER TABLE server_notice_log ADD CONSTRAINT server_notice_log_kind_check CHECK (kind IN ('WEEKLY_REPORT', 'DISK', 'MAP_QUOTA', 'BACKUP', 'HEALTH', 'MEMORY', 'STORE', 'STORE_PROTECTION', 'GEO'));
