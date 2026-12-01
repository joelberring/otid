-- ADR-0170 tillägg 2026-12-01 (ägaren: «kunna kryssa i betalt på plats och kunna få en lista vilka som lagts in manuellt och när
-- (och av vem)»). Avgifterna faktureras i Eventor; O-Tid sparar inga avgifter eller belopp, bara att administratören har
-- kryssat i «Betald på plats», när och av vem.
--
-- race.paid_on_site: tävlingens val «Betalning på plats» (Inställningar), av som förval. Av = kryssrutan syns inte.
-- entry.paid_on_site_at / paid_on_site_by_account_id: när och av vilket konto rutan kryssades i. NULL = inte kryssad; att
-- kryssa ur tömmer båda. Kontot har ingen främmande nyckel (som `actor_account_id` i journalerna): ett borttaget konto eller en
-- återställd säkerhetskopia lämnar bara ett id utan namn. Bara tillägg: nullbara kolumner och en boolean med förval.
ALTER TABLE race ADD COLUMN IF NOT EXISTS paid_on_site boolean NOT NULL DEFAULT false;
ALTER TABLE entry ADD COLUMN IF NOT EXISTS paid_on_site_at timestamptz;
ALTER TABLE entry ADD COLUMN IF NOT EXISTS paid_on_site_by_account_id uuid;
