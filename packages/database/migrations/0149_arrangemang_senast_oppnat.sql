-- Steg F4 (ADR-0170 tillägg 2026-11-28): «Fortsätt där du var» i Mitt O-Tid visar det arrangemang kontot senast öppnade
-- arbetsytan eller banläggningen för. En rad per konto och lopp, uppdaterad när sidan öppnas (högst en gång i minuten).
-- Ingen nyckel till kontot eller loppet: raden tas bort med kontot och läses bara tillsammans med kontots roller i loppet.
--
-- Bara tillägg (migrations/README.md): en ny tabell.
CREATE TABLE IF NOT EXISTS account_race_visit (
  account_id uuid NOT NULL,
  race_id uuid NOT NULL,
  opened_at timestamptz NOT NULL,
  PRIMARY KEY (account_id, race_id)
);
