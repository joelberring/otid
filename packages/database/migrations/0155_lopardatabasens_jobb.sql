-- PLAN.md steg 29, tillägg 2026-12-01 (ADR-0170 beslut 4): löpardatabasen uppdateras som ett jobb i serverprocessen och
-- webben frågar efter läget. En rad per Eventor-organisation (det senaste jobbet); `run_id` byts vid varje start så att ett
-- gammalt jobb aldrig skriver över ett nyare. Status (RUNNING/DONE/FAILED), steg och utfall är koder som koden bestämmer.
-- Bara tillägg: en ny tabell.
CREATE TABLE IF NOT EXISTS runner_database_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eventor_organisation_id text NOT NULL,
  run_id uuid NOT NULL,
  status text NOT NULL,
  step text,
  competitor_count integer NOT NULL DEFAULT 0,
  whole_country boolean NOT NULL DEFAULT false,
  outcome text,
  started_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  finished_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS runner_database_job_organisation_uidx ON runner_database_job (eventor_organisation_id);
