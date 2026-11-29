-- Steg F7: «senast öppnad» (account_race_visit, migration 0149) följer med loppet när det tas bort. Utan nyckel blev raderna
-- kvar efter ett borttaget arrangemang; de betyder inget utan loppet. Först bort med de föräldralösa raderna, sedan nyckeln med
-- ON DELETE CASCADE (borttagningen följer databasens nycklar, purge.ts). Tabellen står kvar utanför säkerhetskopian
-- (race-backup-tables.ts, RACE_BACKUP_EXCLUDED_TABLES).
--
-- Bara tillägg av en nyckel; de rader som tas bort pekar på lopp som inte längre finns och syns aldrig någonstans.
DELETE FROM account_race_visit v WHERE NOT EXISTS (SELECT 1 FROM race r WHERE r.id = v.race_id);
ALTER TABLE account_race_visit ADD CONSTRAINT account_race_visit_race_fk FOREIGN KEY (race_id) REFERENCES race(id) ON DELETE CASCADE;
