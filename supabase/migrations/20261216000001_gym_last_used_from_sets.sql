-- A gym's last_used_at drives the "default to the last gym you trained at"
-- choice when the phone can't place you (no GPS fix indoors). It was only
-- written when a workout started from the AI-suggested sheet, so starting
-- today's workout, an empty workout or a training-block day — or switching
-- gyms mid-workout — never updated it, and the fallback stayed pinned to
-- whichever gym that sheet last used.
--
-- Logging a set at a gym is the honest signal: stamp it from set_logs.

CREATE OR REPLACE FUNCTION touch_gym_last_used_from_set()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.location_id IS NOT NULL THEN
    -- Runs as the inserting user, so gym_locations RLS still applies: a set
    -- can only touch a gym its owner can update.
    UPDATE gym_locations
       SET last_used_at = GREATEST(COALESCE(last_used_at, '-infinity'::timestamptz),
                                   COALESCE(NEW.logged_at, now()))
     WHERE id = NEW.location_id
       AND (last_used_at IS NULL OR last_used_at < COALESCE(NEW.logged_at, now()));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_logs_touch_gym_last_used ON set_logs;
CREATE TRIGGER set_logs_touch_gym_last_used
  AFTER INSERT OR UPDATE OF location_id ON set_logs
  FOR EACH ROW
  EXECUTE FUNCTION touch_gym_last_used_from_set();

-- Backfill from history so the fallback is right immediately.
UPDATE gym_locations g
   SET last_used_at = s.latest
  FROM (
    SELECT location_id, max(logged_at) AS latest
      FROM set_logs
     WHERE location_id IS NOT NULL AND logged_at IS NOT NULL
     GROUP BY location_id
  ) s
 WHERE g.id = s.location_id
   AND (g.last_used_at IS NULL OR g.last_used_at < s.latest);
