-- ============================================================================
-- Repoint rows still referencing merged-away (soft-deleted) exercises
-- ----------------------------------------------------------------------------
-- merge_exercises repoints references once, at merge time, and leaves the
-- duplicate soft-deleted (deleted_at, merged_into). The Hevy/Strong importers
-- matched names against rows INCLUDING those tombstones, so later imports
-- that used a merged-away name ("Lat Pulldown (Cable)") filed their sets
-- under the deleted row: visible in History, missing from the library,
-- trends, and the plan's "last time". The importers now resolve such names
-- to the survivor (services/hevyImport.libraryForMatching); this moves the
-- rows already written.
--
-- Scope: exercise_blocks, workout_template_exercises and ids inside
-- mesocycles JSON — the places an import or a plan writes, none with a
-- uniqueness constraint on exercise_id. Chains (a -> b -> c) are resolved.
-- Only live, non-custom survivors are used (merges are catalog operations);
-- anything else is left alone. Idempotent.
-- ============================================================================

DROP TABLE IF EXISTS _merged_target;
CREATE TEMP TABLE _merged_target AS
WITH RECURSIVE chain AS (
  SELECT e.id AS old_id, e.merged_into AS target, 1 AS depth
  FROM exercises e
  WHERE e.deleted_at IS NOT NULL AND e.merged_into IS NOT NULL
  UNION ALL
  SELECT c.old_id, t.merged_into, c.depth + 1
  FROM chain c
  JOIN exercises t ON t.id = c.target
  WHERE t.deleted_at IS NOT NULL AND t.merged_into IS NOT NULL AND c.depth < 10
)
SELECT DISTINCT ON (c.old_id) c.old_id, c.target AS new_id
FROM chain c
JOIN exercises s ON s.id = c.target
WHERE s.deleted_at IS NULL AND s.is_custom IS NOT TRUE
ORDER BY c.old_id, c.depth DESC;

UPDATE exercise_blocks b SET exercise_id = m.new_id
FROM _merged_target m
WHERE b.exercise_id = m.old_id;

DO $$
BEGIN
  IF to_regclass('public.workout_template_exercises') IS NOT NULL THEN
    UPDATE workout_template_exercises te SET exercise_id = m.new_id
    FROM _merged_target m
    WHERE te.exercise_id = m.old_id;
  END IF;
END $$;

DO $$
DECLARE m RECORD;
BEGIN
  FOR m IN SELECT * FROM _merged_target LOOP
    UPDATE mesocycles x SET
      program_data = CASE WHEN x.program_data IS NULL THEN NULL
        ELSE replace(x.program_data::text, m.old_id::text, m.new_id::text)::jsonb END,
      exercise_overrides = CASE WHEN x.exercise_overrides IS NULL THEN NULL
        ELSE replace(x.exercise_overrides::text, m.old_id::text, m.new_id::text)::jsonb END
    WHERE COALESCE(x.program_data::text, '') LIKE '%' || m.old_id::text || '%'
       OR COALESCE(x.exercise_overrides::text, '') LIKE '%' || m.old_id::text || '%';
  END LOOP;
END $$;

DROP TABLE _merged_target;
