-- Restore schema from migrations that are recorded as applied in production
-- but whose objects were never created there:
--   20241220000001_dropset_configuration       (exercise_blocks drop-set columns)
--   20251229000001_add_back_measurements_and_targets
--   20260116000001_add_cardio_calories_burned
-- Without these, the queries that name them fail outright, and the app
-- swallows the error: body targets never load, back measurements and cardio
-- fail to save, today's cardio list is empty, and drop-set settings reset.
--
-- Everything here is idempotent, so it is safe on a database where the
-- original migrations did run.
-- (20250101000003_stripe_processed_events is deliberately not restored:
-- Stripe is no longer used.)

-- ── exercise_blocks: drop-set configuration ─────────────────────────────
ALTER TABLE exercise_blocks ADD COLUMN IF NOT EXISTS dropsets_per_set SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE exercise_blocks ADD COLUMN IF NOT EXISTS drop_percentage DECIMAL(3,2) NOT NULL DEFAULT 0.25;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_dropsets_per_set') THEN
    ALTER TABLE exercise_blocks ADD CONSTRAINT check_dropsets_per_set
      CHECK (dropsets_per_set >= 0 AND dropsets_per_set <= 5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_drop_percentage') THEN
    ALTER TABLE exercise_blocks ADD CONSTRAINT check_drop_percentage
      CHECK (drop_percentage >= 0.10 AND drop_percentage <= 0.50);
  END IF;
END $$;

-- ── body_measurements: back circumferences ──────────────────────────────
ALTER TABLE body_measurements
  ADD COLUMN IF NOT EXISTS upper_back DECIMAL(5,1),
  ADD COLUMN IF NOT EXISTS lower_back DECIMAL(5,1);

-- ── cardio_log: calories ────────────────────────────────────────────────
ALTER TABLE cardio_log ADD COLUMN IF NOT EXISTS calories_burned INTEGER;
CREATE INDEX IF NOT EXISTS idx_cardio_log_user_date_calories
  ON cardio_log(user_id, logged_at)
  WHERE calories_burned IS NOT NULL;

-- ── body_composition_targets ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS body_composition_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_weight_kg DECIMAL(5,2),
  target_body_fat_percent DECIMAL(4,1),
  target_ffmi DECIMAL(4,2),
  target_neck DECIMAL(5,1),
  target_shoulders DECIMAL(5,1),
  target_chest DECIMAL(5,1),
  target_upper_back DECIMAL(5,1),
  target_lower_back DECIMAL(5,1),
  target_left_bicep DECIMAL(5,1),
  target_right_bicep DECIMAL(5,1),
  target_left_forearm DECIMAL(5,1),
  target_right_forearm DECIMAL(5,1),
  target_waist DECIMAL(5,1),
  target_hips DECIMAL(5,1),
  target_left_thigh DECIMAL(5,1),
  target_right_thigh DECIMAL(5,1),
  target_left_calf DECIMAL(5,1),
  target_right_calf DECIMAL(5,1),
  mesocycle_id UUID REFERENCES mesocycles(id) ON DELETE SET NULL,
  target_date DATE,
  name TEXT,
  notes TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_body_composition_targets_active
  ON body_composition_targets(user_id) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_body_composition_targets_mesocycle
  ON body_composition_targets(mesocycle_id) WHERE mesocycle_id IS NOT NULL;

ALTER TABLE body_composition_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own targets" ON body_composition_targets;
CREATE POLICY "Users can view own targets" ON body_composition_targets
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own targets" ON body_composition_targets;
CREATE POLICY "Users can insert own targets" ON body_composition_targets
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own targets" ON body_composition_targets;
CREATE POLICY "Users can update own targets" ON body_composition_targets
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own targets" ON body_composition_targets;
CREATE POLICY "Users can delete own targets" ON body_composition_targets
  FOR DELETE USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION update_body_composition_targets_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_body_composition_targets_updated_at ON body_composition_targets;
CREATE TRIGGER trigger_body_composition_targets_updated_at
  BEFORE UPDATE ON body_composition_targets
  FOR EACH ROW EXECUTE FUNCTION update_body_composition_targets_updated_at();

-- Setting a target active deactivates the user's other active target, so the
-- one-active-per-user unique index never rejects the save.
CREATE OR REPLACE FUNCTION deactivate_other_targets()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.is_active = true THEN
    UPDATE body_composition_targets
       SET is_active = false
     WHERE user_id = NEW.user_id
       AND id <> NEW.id
       AND is_active = true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_deactivate_other_targets ON body_composition_targets;
CREATE TRIGGER trigger_deactivate_other_targets
  BEFORE INSERT OR UPDATE ON body_composition_targets
  FOR EACH ROW WHEN (NEW.is_active = true)
  EXECUTE FUNCTION deactivate_other_targets();
