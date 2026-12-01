-- Phase 2.1: XP for cardio days and for finished friend challenges.
-- Cardio pays once per Cairo day with a minimum duration and a weekly cap, like workouts.
-- Challenges pay each member who took part once the challenge ends with its goal met.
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
      1000::integer AS challenge_xp, 1::integer AS challenge_weekly_cap, 7::integer AS challenge_min_days,
      3::integer AS challenge_min_workout_days, 60::integer AS challenge_min_cardio_minutes,
      60::integer AS challenge_claim_days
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

-- Members collect challenge XP the next time they open Social, so no cron job is needed
-- and nobody has to tap refresh. A challenge pays once it has ended with its goal met, ran
-- a week or more with two or more members and set a goal of at least 3 workout days or
-- 60 cardio minutes per member; each member is paid only if they logged activity in it.
-- The first check after the end that finds the goal met freezes that result, so members
-- who stop sharing later can't take XP away from the others. An unmet result is rechecked
-- only during the offline grace window (late syncs), then frozen, which bounds the work on
-- every Social open. Members can collect for challenge_claim_days after the end, so a
-- member over the weekly cap, or one who rarely opens Social, is paid later.
CREATE TABLE private.challenge_results (
  challenge_id uuid PRIMARY KEY REFERENCES public.friend_challenges(id) ON DELETE CASCADE,
  met boolean NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.challenge_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.challenge_results FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.settle_challenge_xp() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := (SELECT auth.uid());
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  rules public.xp_rules%ROWTYPE; c record; members integer; met boolean; week_start timestamptz;
BEGIN
  IF actor IS NULL OR NOT private.is_active(actor) THEN RETURN; END IF;
  SELECT * INTO rules FROM public.xp_rules;
  week_start := date_trunc('week', today)::timestamp AT TIME ZONE 'Africa/Cairo';
  FOR c IN
    SELECT f.*, r.met AS decided FROM public.friend_challenges f
    JOIN public.challenge_members m
      ON m.challenge_id = f.id AND m.member_id = actor AND m.status = 'accepted'
    JOIN public.social_accounts a ON a.member_id = actor AND a.sharing
    LEFT JOIN private.challenge_results r ON r.challenge_id = f.id
    WHERE f.status <> 'cancelled' AND f.ends_on < today AND coalesce(r.met, true)
      AND f.ends_on >= greatest(rules.cardio_effective_from, today - rules.challenge_claim_days)
      AND f.ends_on - f.starts_on + 1 >= rules.challenge_min_days
      AND NOT EXISTS (SELECT 1 FROM public.xp_events e WHERE e.member_id = actor
        AND e.source = 'challenge' AND e.source_ref = f.id::text)
    ORDER BY f.ends_on, f.id
  LOOP
    IF c.decided IS NULL THEN
      SELECT count(*) INTO members FROM public.challenge_members
        WHERE challenge_id = c.id AND status = 'accepted';
      met := members >= 2 AND c.goal >= members * (CASE c.metric
          WHEN 'workout_days' THEN rules.challenge_min_workout_days
          ELSE rules.challenge_min_cardio_minutes END)
        AND private.challenge_total(c.id) >= c.goal;
      IF met OR c.ends_on < today - rules.offline_grace_days THEN
        INSERT INTO private.challenge_results(challenge_id, met) VALUES (c.id, met)
          ON CONFLICT DO NOTHING;
      END IF;
      CONTINUE WHEN NOT met;
      UPDATE public.friend_challenges SET status = 'completed',
        completed_at = coalesce(completed_at, now()) WHERE id = c.id AND status = 'active';
    END IF;
    -- Took part: the same logs challenge_total counts, for this member only.
    CONTINUE WHEN NOT (CASE WHEN c.metric = 'workout_days' THEN EXISTS (
        SELECT 1 FROM public.workout_sessions w WHERE w.member_id = actor AND w.origin = 'native'
          AND w.finished_at IS NOT NULL
          AND (w.finished_at AT TIME ZONE 'Africa/Cairo')::date BETWEEN c.starts_on AND c.ends_on
          AND EXISTS (SELECT 1 FROM public.set_logs s WHERE s.session_id = w.id
            AND s.set_role = 'working' AND (s.reps > 0 OR s.duration_seconds > 0)))
      ELSE EXISTS (SELECT 1 FROM public.cardio_logs l WHERE l.member_id = actor
        AND l.deleted_at IS NULL AND l.log_date BETWEEN c.starts_on AND c.ends_on) END);
    -- Lock only when paying, so Social calls with nothing due never wait on XP awards.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pf-xp:' || actor::text, 0));
    EXIT WHEN (SELECT count(*) FROM public.xp_events WHERE member_id = actor
      AND source = 'challenge' AND created_at >= week_start) >= rules.challenge_weekly_cap;
    PERFORM public.award_xp(actor, rules.challenge_xp, 'challenge', c.id::text);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.settle_challenge_xp() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.settle_challenge_xp() TO authenticated;

CREATE OR REPLACE FUNCTION public.social_action(_op text, _data jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  PERFORM private.settle_challenge_xp();
  RETURN private.social_action(_op, _data);
END $$;
