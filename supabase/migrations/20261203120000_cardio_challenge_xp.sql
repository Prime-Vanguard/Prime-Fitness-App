-- Phase 2.1: XP for cardio days and for finished friend challenges.
-- Cardio pays once per Cairo day with a minimum duration and a weekly cap, like workouts.
-- Challenges pay each accepted member once when the shared goal is reached.
SET LOCAL lock_timeout = '5s';

-- Append the new constants; existing columns keep their values and order.
-- Cardio pays only for days from this release on, so old logs edited later mint nothing.
DO $$
DECLARE
  frozen date := (SELECT effective_from FROM public.xp_rules);
  quests date := (SELECT quest_effective_from FROM public.xp_rules);
BEGIN
  EXECUTE format($view$
    CREATE OR REPLACE VIEW public.xp_rules WITH (security_invoker = true) AS SELECT
      'million-xp-v1'::text AS policy_version, 1000000::integer AS level_100_xp,
      3500::integer AS workout_xp, 5::integer AS workout_weekly_cap,
      650::integer AS nutrition_day_xp, 600::integer AS body_week_xp,
      7::integer AS offline_grace_days, %L::date AS effective_from,
      3::integer AS quest_workout_goal, 5::integer AS quest_nutrition_goal,
      1::integer AS quest_body_goal, 250::integer AS quest_xp, 750::integer AS quest_week_xp,
      %L::date AS quest_effective_from,
      1500::integer AS cardio_xp, 15::integer AS cardio_min_minutes, 5::integer AS cardio_weekly_cap,
      %L::date AS cardio_effective_from,
      1000::integer AS challenge_xp, 1::integer AS challenge_weekly_cap, 7::integer AS challenge_min_days
  $view$, frozen, quests, (now() AT TIME ZONE 'Africa/Cairo')::date);
END $$;

ALTER TABLE private.xp_activity_credits
  DROP CONSTRAINT xp_activity_credits_kind_check,
  ADD CONSTRAINT xp_activity_credits_kind_check
    CHECK (kind IN ('workout', 'nutrition_day', 'body_check', 'cardio'));

-- Same rules as before, with the weekly cap applied to cardio days as well as workouts.
CREATE OR REPLACE FUNCTION private.claim_activity_xp(_member uuid, _kind text, _day date, _ref text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE rules public.xp_rules%ROWTYPE; period date; claimed integer;
BEGIN
  IF NOT private.is_active(_member) THEN RETURN false; END IF;
  SELECT * INTO rules FROM public.xp_rules;
  IF _day > (now() AT TIME ZONE 'Africa/Cairo')::date
    OR _day < greatest(rules.effective_from,
      (now() AT TIME ZONE 'Africa/Cairo')::date - rules.offline_grace_days)
    THEN RETURN false; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pf-xp:' || _member::text, 0));
  IF EXISTS (SELECT 1 FROM public.xp_events WHERE member_id = _member
    AND source = _kind AND source_ref = _ref) THEN RETURN false; END IF;
  period := CASE WHEN _kind = 'body_check' THEN date_trunc('week', _day)::date ELSE _day END;
  IF _kind IN ('workout', 'cardio') AND (SELECT count(*) FROM private.xp_activity_credits
    WHERE member_id = _member AND kind = _kind
    AND credit_date >= date_trunc('week', _day)::date
    AND credit_date < date_trunc('week', _day)::date + 7)
    >= (CASE _kind WHEN 'workout' THEN rules.workout_weekly_cap ELSE rules.cardio_weekly_cap END)
    THEN RETURN false; END IF;
  INSERT INTO private.xp_activity_credits VALUES (_member, _kind, period) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS claimed = ROW_COUNT;
  RETURN claimed > 0;
END $$;
REVOKE ALL ON FUNCTION private.claim_activity_xp(uuid,text,date,text) FROM PUBLIC, anon, authenticated;

-- Counts the day's live logs; HIIT counts work time only, as challenge totals do.
-- A malformed interval counts as zero instead of failing the member's save.
CREATE FUNCTION private.xp_on_cardio() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE rules public.xp_rules%ROWTYPE; minutes numeric;
BEGIN
  SELECT * INTO rules FROM public.xp_rules;
  IF NEW.deleted_at IS NOT NULL OR NEW.log_date < rules.cardio_effective_from THEN RETURN NULL; END IF;
  SELECT coalesce(sum(CASE WHEN l.activity = 'hiit' THEN
      CASE WHEN l.intervals->>'work' ~ '^[0-9]{1,5}$' AND l.intervals->>'rounds' ~ '^[0-9]{1,4}$'
        THEN (l.intervals->>'work')::integer * (l.intervals->>'rounds')::integer ELSE 0 END
    ELSE l.duration_seconds END), 0) / 60.0
  INTO minutes
  FROM public.cardio_logs l
  WHERE l.member_id = NEW.member_id AND l.log_date = NEW.log_date AND l.deleted_at IS NULL;
  IF minutes >= rules.cardio_min_minutes
    AND private.claim_activity_xp(NEW.member_id, 'cardio', NEW.log_date, NEW.log_date::text) THEN
    PERFORM public.award_xp(NEW.member_id, rules.cardio_xp, 'cardio', NEW.log_date::text);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.xp_on_cardio() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER xp_on_cardio AFTER INSERT OR UPDATE ON public.cardio_logs
FOR EACH ROW EXECUTE FUNCTION private.xp_on_cardio();

-- A challenge pays when it first turns completed, only if it ran at least a week with
-- two or more accepted members, so a member can't farm XP from short solo challenges.
-- award_xp ignores repeats, so a challenge that reopens and completes again pays once.
CREATE FUNCTION private.xp_on_challenge() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE rules public.xp_rules%ROWTYPE; m uuid; week_start timestamptz;
BEGIN
  SELECT * INTO rules FROM public.xp_rules;
  IF NEW.ends_on - NEW.starts_on + 1 < rules.challenge_min_days
    OR NEW.ends_on < rules.cardio_effective_from
    OR (SELECT count(*) FROM public.challenge_members
      WHERE challenge_id = NEW.id AND status = 'accepted') < 2 THEN RETURN NULL; END IF;
  week_start := date_trunc('week', (now() AT TIME ZONE 'Africa/Cairo')::date)::timestamp
    AT TIME ZONE 'Africa/Cairo';
  FOR m IN SELECT p.member_id FROM public.challenge_members p
    JOIN public.social_accounts a ON a.member_id = p.member_id AND a.sharing
    WHERE p.challenge_id = NEW.id AND p.status = 'accepted' AND private.is_active(p.member_id)
    ORDER BY p.member_id
  LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pf-xp:' || m::text, 0));
    IF (SELECT count(*) FROM public.xp_events WHERE member_id = m AND source = 'challenge'
      AND created_at >= week_start) < rules.challenge_weekly_cap THEN
      PERFORM public.award_xp(m, rules.challenge_xp, 'challenge', NEW.id::text);
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.xp_on_challenge() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER xp_on_challenge AFTER UPDATE OF status ON public.friend_challenges
FOR EACH ROW WHEN (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed')
EXECUTE FUNCTION private.xp_on_challenge();
