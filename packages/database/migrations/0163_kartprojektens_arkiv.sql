-- ADR-0233 (ägarens beslut 2026-12-06, punkt 3 och 4): kartprojektens historik och vilande projekt i förrådet.
--
-- Bara tillägg (AGENTS.md, migrations/README.md): nya kolumner och en ny tabell, `state` blir nullbar i ändringsloggen och
-- förslagens ändringar (en lättnad), och frigörandet av kartinnehåll känner till de nya referenserna.
--
-- * `map_project_history_chunk`: en komprimerad bit i förrådet (kartinnehåll i `map_content`, `stored_in = 'STORE'`) med
--   `state` för en omgång rader ur `map_project_edit` (EDIT) eller `map_project_proposal_edit` (PROPOSAL_EDIT) i ett projekt.
--   Raderna pekar på sin bit (`state_chunk_id`), biten på innehållet. Så länge en rad finns kan biten inte tas bort, och så
--   länge biten finns släpps inte innehållet; när projektet tas bort försvinner raderna och biten, utlösaren släpper innehållet
--   och förrådets vanliga frist (`OTID_ARCHIVE_ORPHAN_DAYS`) gäller.
-- * `map_project.archived_at` m.fl.: ett vilande projekts objekt ligger i förrådet (`archive_sha256`) och inte i
--   `map_project_object`. `last_used_at` är när projektet senast användes (högst var 10:e minut).
ALTER TABLE map_project ADD COLUMN IF NOT EXISTS last_used_at timestamptz;
ALTER TABLE map_project ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE map_project ADD COLUMN IF NOT EXISTS archive_sha256 text;
ALTER TABLE map_project ADD COLUMN IF NOT EXISTS archive_bytes bigint;
ALTER TABLE map_project ADD COLUMN IF NOT EXISTS archive_objects integer;
ALTER TABLE map_project ADD COLUMN IF NOT EXISTS archive_changes integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'map_project_archive_fkey') THEN
    ALTER TABLE map_project ADD CONSTRAINT map_project_archive_fkey FOREIGN KEY (archive_sha256) REFERENCES map_content (sha256) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'map_project_archive_check') THEN
    ALTER TABLE map_project ADD CONSTRAINT map_project_archive_check CHECK ((archived_at IS NULL) = (archive_sha256 IS NULL)
      AND (archive_sha256 IS NULL OR (archive_sha256 ~ '^[a-f0-9]{64}$' AND archive_bytes > 0 AND archive_objects >= 0))) NOT VALID;
  END IF;
END $$;
ALTER TABLE map_project VALIDATE CONSTRAINT map_project_archive_fkey;
ALTER TABLE map_project VALIDATE CONSTRAINT map_project_archive_check;
CREATE INDEX IF NOT EXISTS map_project_archive_idx ON map_project (archive_sha256) WHERE archive_sha256 IS NOT NULL;

CREATE TABLE IF NOT EXISTS map_project_history_chunk (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES map_project (id),
  kind text NOT NULL,
  content_sha256 text NOT NULL REFERENCES map_content (sha256),
  row_count integer NOT NULL,
  -- Bitens storlek i förrådet (komprimerad) och ungefär vad raderna tog i databasen.
  byte_length bigint NOT NULL,
  state_bytes bigint NOT NULL,
  seq_from bigint,
  seq_to bigint,
  from_at timestamptz NOT NULL,
  to_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  CONSTRAINT map_project_history_chunk_kind_check CHECK (kind IN ('EDIT', 'PROPOSAL_EDIT')),
  CONSTRAINT map_project_history_chunk_count_check CHECK (row_count > 0 AND byte_length > 0 AND state_bytes >= 0)
);
CREATE INDEX IF NOT EXISTS map_project_history_chunk_project_idx ON map_project_history_chunk (project_id, created_at);
CREATE INDEX IF NOT EXISTS map_project_history_chunk_content_idx ON map_project_history_chunk (content_sha256);

ALTER TABLE map_project_edit ALTER COLUMN state DROP NOT NULL;
ALTER TABLE map_project_proposal_edit ALTER COLUMN state DROP NOT NULL;
ALTER TABLE map_project_edit ADD COLUMN IF NOT EXISTS state_chunk_id uuid;
ALTER TABLE map_project_proposal_edit ADD COLUMN IF NOT EXISTS state_chunk_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'map_project_edit_chunk_fkey') THEN
    ALTER TABLE map_project_edit ADD CONSTRAINT map_project_edit_chunk_fkey FOREIGN KEY (state_chunk_id)
      REFERENCES map_project_history_chunk (id) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'map_project_proposal_edit_chunk_fkey') THEN
    ALTER TABLE map_project_proposal_edit ADD CONSTRAINT map_project_proposal_edit_chunk_fkey FOREIGN KEY (state_chunk_id)
      REFERENCES map_project_history_chunk (id) NOT VALID;
  END IF;
  -- Antingen står `state` kvar eller så pekar raden på biten som har det.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'map_project_edit_state_kept_check') THEN
    ALTER TABLE map_project_edit ADD CONSTRAINT map_project_edit_state_kept_check CHECK (state IS NOT NULL OR state_chunk_id IS NOT NULL) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'map_project_proposal_edit_state_kept_check') THEN
    ALTER TABLE map_project_proposal_edit ADD CONSTRAINT map_project_proposal_edit_state_kept_check
      CHECK (state IS NOT NULL OR state_chunk_id IS NOT NULL) NOT VALID;
  END IF;
END $$;
-- Villkoren lämnas NOT VALID på de stora tabellerna: befintliga rader har `state` och ingen bit (uppfyller dem), och en
-- validering i samma transaktion som ADD COLUMN skulle läsa hela tabellen under det exklusiva låset. Nya och ändrade rader prövas.

-- Biten tas bort först när raderna som pekar på den är borta (projektet raderas); indexen gör den kontrollen snabb, och
-- flytten letar efter rader som ännu har kvar sitt `state`.
CREATE INDEX CONCURRENTLY IF NOT EXISTS map_project_edit_chunk_idx ON map_project_edit (state_chunk_id) WHERE state_chunk_id IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS map_project_proposal_edit_chunk_idx ON map_project_proposal_edit (state_chunk_id) WHERE state_chunk_id IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS map_project_edit_state_left_idx ON map_project_edit (project_id, received_at) WHERE state IS NOT NULL;

-- Frigörandet (0145) känner till de nya referenserna.
CREATE OR REPLACE FUNCTION otid_map_content_release(p_sha text) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_sha IS NULL THEN RETURN; END IF;
  SELECT content_id INTO v_id FROM map_content WHERE sha256 = p_sha FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM race_map WHERE content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM race_map_source WHERE content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM training_group_map WHERE content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM training_group_map_source WHERE content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM club_map_version WHERE content_sha256 = p_sha OR preview_content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM map_project WHERE base_sha256 = p_sha OR archive_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM map_project_output WHERE content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM map_project_layer WHERE content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM map_project_geo_output WHERE content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM map_project_history_chunk WHERE content_sha256 = p_sha)
    OR EXISTS (SELECT 1 FROM public_map_listing WHERE content_sha256 = p_sha OR preview_content_sha256 = p_sha) THEN
    RETURN;
  END IF;
  DELETE FROM map_content WHERE sha256 = p_sha;
  DELETE FROM map_content_part WHERE content_id = v_id;
END;
$$;

DROP TRIGGER IF EXISTS map_project_history_chunk_content_release ON map_project_history_chunk;
CREATE TRIGGER map_project_history_chunk_content_release AFTER DELETE OR UPDATE OF content_sha256 ON map_project_history_chunk
  FOR EACH ROW EXECUTE FUNCTION otid_map_content_reference_changed();

CREATE OR REPLACE FUNCTION otid_map_project_archive_changed() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.archive_sha256 IS NOT DISTINCT FROM OLD.archive_sha256 THEN RETURN NULL; END IF;
  PERFORM otid_map_content_release(OLD.archive_sha256);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS map_project_archive_release ON map_project;
CREATE TRIGGER map_project_archive_release AFTER DELETE OR UPDATE OF archive_sha256 ON map_project
  FOR EACH ROW EXECUTE FUNCTION otid_map_project_archive_changed();
