-- Workout times come from the device clock. A phone a few seconds fast sent finished_at > now(),
-- so xp_on_workout skipped XP, quest credit and badges for good. Clamp both times to the server clock.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

CREATE FUNCTION private.clamp_workout_times() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='INSERT' OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
    NEW.started_at := least(NEW.started_at, now());
  END IF;
  IF NEW.finished_at IS NOT NULL AND (TG_OP='INSERT' OR NEW.finished_at IS DISTINCT FROM OLD.finished_at) THEN
    NEW.finished_at := least(NEW.finished_at, now());
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.clamp_workout_times() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER clamp_workout_times BEFORE INSERT OR UPDATE OF started_at, finished_at ON public.workout_sessions
  FOR EACH ROW EXECUTE FUNCTION private.clamp_workout_times();

-- Repair: replay the workout award for recent native sessions that earned nothing.
-- claim_activity_xp keeps it idempotent and inside the offline grace window and weekly cap.
DO $$ DECLARE s record; c integer;
BEGIN
  FOR s IN
    SELECT w.id, w.member_id, w.started_at FROM public.workout_sessions w
    WHERE w.origin='native' AND w.finished_at IS NOT NULL AND w.finished_at >= w.started_at
      AND w.finished_at >= now() - interval '30 days'
      AND NOT EXISTS (SELECT 1 FROM public.xp_events e WHERE e.member_id=w.member_id AND e.source='workout' AND e.source_ref=w.id::text)
      AND EXISTS (SELECT 1 FROM public.set_logs l WHERE l.session_id=w.id AND l.member_id=w.member_id AND l.set_role='working' AND (l.reps>0 OR l.duration_seconds>0))
    ORDER BY w.finished_at
  LOOP
    IF private.claim_activity_xp(s.member_id,'workout',(s.started_at AT TIME ZONE 'Africa/Cairo')::date,s.id::text) THEN
      PERFORM public.award_xp(s.member_id,(SELECT workout_xp FROM public.xp_rules),'workout',s.id::text);
      SELECT count(*) INTO c FROM private.xp_activity_credits WHERE member_id=s.member_id AND kind='workout';
      IF c>=1 THEN PERFORM public.grant_badge(s.member_id,'first_workout'); END IF;
      IF c>=10 THEN PERFORM public.grant_badge(s.member_id,'workouts_10'); END IF;
      IF c>=50 THEN PERFORM public.grant_badge(s.member_id,'workouts_50'); END IF;
      IF c>=100 THEN PERFORM public.grant_badge(s.member_id,'workouts_100'); END IF;
    END IF;
  END LOOP;
END $$;
