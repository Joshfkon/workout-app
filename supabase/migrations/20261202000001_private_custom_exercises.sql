-- ============================================================================
-- Custom exercises become private to the account that created them
-- ----------------------------------------------------------------------------
-- Reverses the beta "shared library" (20260903000001_shared_exercise_editing):
-- the initial schema's "Anyone can view exercises" USING (true) policy was
-- never dropped, so — SELECT policies being OR'd — every account saw, and via
-- update_catalog_exercise could edit, every other account's custom exercises.
-- Before public launch that is a privacy problem (custom names are free text:
-- "Seated Leg Curl (Lobby Back Room)", "Squat max MD") and a data-integrity
-- one (anyone could retag an exercise feeding someone else's volume).
--
-- It also corrupted imports. exercises.name was globally UNIQUE, so when a
-- new user's Hevy import created "Squat (Barbell)" and another account
-- already had a custom of that name, the insert failed and the importer's
-- fallback (ilike on name) picked up the OTHER account's row. That user's
-- history then lived on a stranger's exercise, apart from the stock
-- "Barbell Back Squat" their plan uses ("First time on this lift").
--
-- This migration:
--   1. Copies every custom exercise another account has used into that
--      account, and repoints that account's rows (history, settings,
--      templates, mesocycle JSON) to its copy. Nothing anyone logged is lost
--      or changes meaning; it just stops being shared.
--   2. Replaces the global UNIQUE(name) with: stock names unique, custom
--      names unique per owner, and no custom may reuse a stock name (that
--      invariant held before and name lookups rely on it).
--   3. Drops the USING (true) SELECT policy. Stock rows stay visible to all;
--      custom rows only to their creator.
--   4. update_catalog_exercise (the audited shared write path) now refuses
--      another account's custom row. Stock rows stay editable, audited, as
--      the 2026-09-03 decision intended for the catalog.
--
-- Safe to re-run: step 1 finds nothing left to copy, the rest is idempotent.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Copy shared custom exercises to every other account that uses them
-- ---------------------------------------------------------------------------

-- (exercise, user) pairs where the user is not the creator.
DROP TABLE IF EXISTS _shared_use, _user_exercise_refs, _copy_map;
CREATE TEMP TABLE _shared_use (exercise_id UUID, user_id UUID);

-- History: exercise_blocks has no user column; its session does.
INSERT INTO _shared_use
SELECT DISTINCT b.exercise_id, s.user_id
FROM exercise_blocks b
JOIN workout_sessions s ON s.id = b.workout_session_id
JOIN exercises e ON e.id = b.exercise_id
WHERE e.is_custom = TRUE AND e.created_by IS DISTINCT FROM s.user_id;

-- Templates: workout_template_exercises -> workout_templates.user_id.
DO $$
BEGIN
  IF to_regclass('public.workout_template_exercises') IS NOT NULL THEN
    INSERT INTO _shared_use
    SELECT DISTINCT te.exercise_id, t.user_id
    FROM workout_template_exercises te
    JOIN workout_templates t ON t.id = te.template_id
    JOIN exercises e ON e.id = te.exercise_id
    WHERE e.is_custom = TRUE AND e.created_by IS DISTINCT FROM t.user_id;
  END IF;
END $$;

-- Every user-scoped table that stores an exercise id directly.
CREATE TEMP TABLE _user_exercise_refs (tbl TEXT, col TEXT);
INSERT INTO _user_exercise_refs VALUES
  ('exercise_performance_snapshots', 'exercise_id'),
  ('plateau_alerts',                 'exercise_id'),
  ('user_exercise_preferences',      'exercise_id'),
  ('user_exercise_settings',         'exercise_id'),
  ('amrap_calibrations',             'exercise_id'),
  ('exercise_usage_history',         'exercise_id'),
  ('exercise_location_availability', 'exercise_id'),
  ('joint_pain_events',              'exercise_id'),
  ('machine_calibrations',           'exercise_id'),
  ('stabilizer_warning_events',      'exercise_id'),
  ('workout_plan_review_events',     'exercise_id'),
  ('workout_plan_review_events',     'replacement_exercise_id'),
  ('leaderboard_entries',            'exercise_id');

-- Keep only tables/columns that exist here (some features were removed).
DELETE FROM _user_exercise_refs r
WHERE NOT EXISTS (
  SELECT 1 FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = r.tbl AND c.column_name = r.col
) OR NOT EXISTS (
  SELECT 1 FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = r.tbl AND c.column_name = 'user_id'
);

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT tbl, col FROM _user_exercise_refs LOOP
    EXECUTE format(
      'INSERT INTO _shared_use
         SELECT DISTINCT x.%2$I, x.user_id
         FROM public.%1$I x
         JOIN exercises e ON e.id = x.%2$I
         WHERE e.is_custom = TRUE AND x.user_id IS NOT NULL
           AND e.created_by IS DISTINCT FROM x.user_id',
      r.tbl, r.col);
  END LOOP;
END $$;

-- Mesocycles keep exercise ids inside program_data / exercise_overrides JSON.
INSERT INTO _shared_use
SELECT DISTINCT e.id, m.user_id
FROM mesocycles m
JOIN exercises e
  ON e.is_custom = TRUE
 AND e.created_by IS DISTINCT FROM m.user_id
 AND (COALESCE(m.program_data::text, '') LIKE '%' || e.id::text || '%'
      OR COALESCE(m.exercise_overrides::text, '') LIKE '%' || e.id::text || '%');

-- One new id per (exercise, user).
CREATE TEMP TABLE _copy_map AS
SELECT old_id, user_id, gen_random_uuid() AS new_id
FROM (
  SELECT DISTINCT exercise_id AS old_id, user_id
  FROM _shared_use
  WHERE user_id IS NOT NULL
) pairs;

-- The global UNIQUE(name) has to go before copies (same names) can exist.
ALTER TABLE exercises DROP CONSTRAINT IF EXISTS exercises_name_key;

-- Insert the copies: every column of the original, new id and owner.
INSERT INTO exercises
SELECT (jsonb_populate_record(
          NULL::exercises,
          to_jsonb(e) || jsonb_build_object('id', cm.new_id, 'created_by', cm.user_id)
        )).*
FROM _copy_map cm
JOIN exercises e ON e.id = cm.old_id;

-- Repoint the user's own rows to their copy.
UPDATE exercise_blocks b SET exercise_id = cm.new_id
FROM _copy_map cm, workout_sessions s
WHERE b.exercise_id = cm.old_id
  AND s.id = b.workout_session_id
  AND s.user_id = cm.user_id;

DO $$
BEGIN
  IF to_regclass('public.workout_template_exercises') IS NOT NULL THEN
    UPDATE workout_template_exercises te SET exercise_id = cm.new_id
    FROM _copy_map cm, workout_templates t
    WHERE te.exercise_id = cm.old_id
      AND t.id = te.template_id
      AND t.user_id = cm.user_id;
  END IF;
END $$;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT tbl, col FROM _user_exercise_refs LOOP
    EXECUTE format(
      'UPDATE public.%1$I x SET %2$I = cm.new_id
         FROM _copy_map cm
         WHERE x.%2$I = cm.old_id AND x.user_id = cm.user_id',
      r.tbl, r.col);
  END LOOP;
END $$;

-- UUIDs are unique strings, so a text replace inside the JSON is exact.
DO $$
DECLARE cm RECORD;
BEGIN
  FOR cm IN SELECT * FROM _copy_map LOOP
    UPDATE mesocycles m SET
      program_data = CASE WHEN m.program_data IS NULL THEN NULL
        ELSE replace(m.program_data::text, cm.old_id::text, cm.new_id::text)::jsonb END,
      exercise_overrides = CASE WHEN m.exercise_overrides IS NULL THEN NULL
        ELSE replace(m.exercise_overrides::text, cm.old_id::text, cm.new_id::text)::jsonb END
    WHERE m.user_id = cm.user_id
      AND (COALESCE(m.program_data::text, '') LIKE '%' || cm.old_id::text || '%'
           OR COALESCE(m.exercise_overrides::text, '') LIKE '%' || cm.old_id::text || '%');
  END LOOP;
END $$;

DROP TABLE _shared_use, _user_exercise_refs, _copy_map;

-- ---------------------------------------------------------------------------
-- 2. Name uniqueness: per catalog / per owner
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS exercises_stock_name_key
  ON exercises (name) WHERE is_custom IS NOT TRUE;
CREATE UNIQUE INDEX IF NOT EXISTS exercises_custom_owner_name_key
  ON exercises (created_by, name) WHERE is_custom = TRUE;

-- A custom may not take a stock name: name lookups (importers, seeds) treat
-- a stock name as one exercise. Raised as unique_violation so callers that
-- fall back on a duplicate name (runHevyImport) find the stock row.
CREATE OR REPLACE FUNCTION exercises_custom_name_not_stock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.is_custom = TRUE AND EXISTS (
    SELECT 1 FROM public.exercises s
    WHERE s.is_custom IS NOT TRUE AND s.name = NEW.name AND s.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'An exercise named "%" is already in the library', NEW.name
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS exercises_custom_name_not_stock ON exercises;
CREATE TRIGGER exercises_custom_name_not_stock
  BEFORE INSERT OR UPDATE OF name, is_custom ON exercises
  FOR EACH ROW EXECUTE FUNCTION exercises_custom_name_not_stock();

-- ---------------------------------------------------------------------------
-- 3. Visibility: stock to everyone, custom to its creator
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Anyone can view exercises" ON exercises;

DROP POLICY IF EXISTS "Anyone can view non-custom exercises" ON exercises;
CREATE POLICY "Anyone can view non-custom exercises" ON exercises
  FOR SELECT USING (is_custom = FALSE OR is_custom IS NULL);

DROP POLICY IF EXISTS "Users can view their custom exercises" ON exercises;
CREATE POLICY "Users can view their custom exercises" ON exercises
  FOR SELECT USING (is_custom = TRUE AND created_by = auth.uid());

-- ---------------------------------------------------------------------------
-- 4. Shared write path: stock rows and your own customs only
-- ---------------------------------------------------------------------------
-- Same as 20260903000001 plus the ownership check after the soft-delete one.

CREATE OR REPLACE FUNCTION update_catalog_exercise(
  p_exercise_id UUID,
  p_patch JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed CONSTANT TEXT[] := ARRAY[
    'name', 'is_bodyweight', 'bodyweight_type', 'assistance_type',
    'equipment', 'equipment_required', 'movement_pattern', 'primary_muscle',
    'secondary_muscles', 'hypertrophy_tier', 'default_rep_range',
    'default_rir', 'setup_note', 'youtube_video_id'
  ];
  v_key TEXT;
  v_row public.exercises%ROWTYPE;
  v_old JSONB := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'update_catalog_exercise: not authenticated';
  END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' OR p_patch = '{}'::jsonb THEN
    RAISE EXCEPTION 'update_catalog_exercise: patch must be a non-empty object';
  END IF;

  SELECT * INTO v_row FROM public.exercises WHERE id = p_exercise_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'update_catalog_exercise: exercise % does not exist', p_exercise_id;
  END IF;
  IF v_row.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'update_catalog_exercise: "%" is soft-deleted; restore it before editing', v_row.name;
  END IF;
  -- Custom rows are private: only their creator may edit them.
  IF v_row.is_custom = TRUE AND v_row.created_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'update_catalog_exercise: exercise % does not exist', p_exercise_id;
  END IF;

  -- Whitelist enforcement + old-value capture for exactly the touched keys.
  FOR v_key IN SELECT jsonb_object_keys(p_patch) LOOP
    IF NOT (v_key = ANY (v_allowed)) THEN
      RAISE EXCEPTION 'update_catalog_exercise: column "%" is not editable', v_key;
    END IF;
    v_old := v_old || jsonb_build_object(v_key, to_jsonb(v_row) -> v_key);
  END LOOP;

  -- Audit BEFORE the write; same transaction, so a failed write rolls both back.
  INSERT INTO exercise_catalog_edit_audit (exercise_id, edited_by, old_values, new_values)
  VALUES (p_exercise_id, auth.uid(), v_old, p_patch);

  UPDATE public.exercises e SET
    name               = CASE WHEN p_patch ? 'name' THEN p_patch->>'name' ELSE e.name END,
    is_bodyweight      = CASE WHEN p_patch ? 'is_bodyweight' THEN (p_patch->>'is_bodyweight')::boolean ELSE e.is_bodyweight END,
    bodyweight_type    = CASE WHEN p_patch ? 'bodyweight_type' THEN p_patch->>'bodyweight_type' ELSE e.bodyweight_type END,
    assistance_type    = CASE WHEN p_patch ? 'assistance_type' THEN p_patch->>'assistance_type' ELSE e.assistance_type END,
    equipment          = CASE WHEN p_patch ? 'equipment' THEN p_patch->>'equipment' ELSE e.equipment END,
    equipment_required = CASE WHEN p_patch ? 'equipment_required' THEN ARRAY(SELECT jsonb_array_elements_text(p_patch->'equipment_required')) ELSE e.equipment_required END,
    movement_pattern   = CASE WHEN p_patch ? 'movement_pattern' THEN p_patch->>'movement_pattern' ELSE e.movement_pattern END,
    primary_muscle     = CASE WHEN p_patch ? 'primary_muscle' THEN p_patch->>'primary_muscle' ELSE e.primary_muscle END,
    secondary_muscles  = CASE WHEN p_patch ? 'secondary_muscles' THEN ARRAY(SELECT jsonb_array_elements_text(p_patch->'secondary_muscles')) ELSE e.secondary_muscles END,
    hypertrophy_tier   = CASE WHEN p_patch ? 'hypertrophy_tier' THEN p_patch->>'hypertrophy_tier' ELSE e.hypertrophy_tier END,
    default_rep_range  = CASE WHEN p_patch ? 'default_rep_range' THEN ARRAY(SELECT (jsonb_array_elements_text(p_patch->'default_rep_range'))::integer) ELSE e.default_rep_range END,
    default_rir        = CASE WHEN p_patch ? 'default_rir' THEN (p_patch->>'default_rir')::integer ELSE e.default_rir END,
    setup_note         = CASE WHEN p_patch ? 'setup_note' THEN p_patch->>'setup_note' ELSE e.setup_note END,
    youtube_video_id   = CASE WHEN p_patch ? 'youtube_video_id' THEN p_patch->>'youtube_video_id' ELSE e.youtube_video_id END
  WHERE e.id = p_exercise_id;

  RETURN jsonb_build_object('id', p_exercise_id, 'updated', true);
END;
$$;

REVOKE ALL ON FUNCTION update_catalog_exercise(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION update_catalog_exercise(UUID, JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION update_catalog_exercise(UUID, JSONB) TO authenticated, service_role;

