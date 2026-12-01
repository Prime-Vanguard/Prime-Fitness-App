SET LOCAL lock_timeout = '5s';

-- Founder decision 2026-12-01: the coach sets rest days per week for a rotation program.
-- Rotation programs have no dates, so their rest days use the automatic weekly rule with the
-- coach's number instead of the default 3. NULL keeps the default. Calendar programs keep
-- their planned rest days and ignore this value.
ALTER TABLE public.programs
  ADD COLUMN rest_days_per_week smallint CHECK (rest_days_per_week BETWEEN 0 AND 6);
ALTER TABLE public.program_versions
  ADD COLUMN rest_days_per_week smallint CHECK (rest_days_per_week BETWEEN 0 AND 6);

-- Publishing freezes the draft's value into the version, like name and weeks.
CREATE FUNCTION private.capture_program_rest_days() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  SELECT rest_days_per_week INTO NEW.rest_days_per_week FROM public.programs WHERE id = NEW.program_id;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION private.capture_program_rest_days() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER capture_program_rest_days BEFORE INSERT ON public.program_versions
  FOR EACH ROW EXECUTE FUNCTION private.capture_program_rest_days();

-- Same as 20261030153540, plus rest days in the "unchanged retry reuses the version" check.
CREATE OR REPLACE FUNCTION public.publish_program(_program uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p public.programs; v public.program_versions; content jsonb; result uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT private.is_admin(auth.uid()) OR NOT private.is_active(auth.uid()) THEN RAISE EXCEPTION 'Active administrator access required'; END IF;
 SELECT * INTO STRICT p FROM public.programs WHERE id=_program FOR UPDATE;
 PERFORM 1 FROM public.exercises e WHERE EXISTS(SELECT 1 FROM public.program_items i WHERE i.program_id=p.id AND i.exercise_id=e.id) ORDER BY e.id FOR SHARE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'exercise_id',i.exercise_id,'week',i.week,'day',i.day,'target_sets',i.target_sets,'target_reps',i.target_reps,'position',i.position,'name_en',e.name_en,'name_ar',e.name_ar,'muscle',e.muscle,'equipment',e.equipment,'logging_mode',e.logging_mode,'load_convention',e.load_convention) ORDER BY i.week,i.day,i.position,i.id),'[]'::jsonb)
 INTO content FROM public.program_items i JOIN public.exercises e ON e.id=i.exercise_id WHERE i.program_id=_program;
 SELECT * INTO v FROM public.program_versions WHERE program_id=_program ORDER BY version DESC LIMIT 1;
 IF jsonb_array_length(content)=0 THEN RAISE EXCEPTION 'Add exercises before publishing'; END IF;
 IF v.id IS NOT NULL AND (v.name,v.description,v.weeks,v.items,v.rest_days_per_week) IS NOT DISTINCT FROM (p.name,p.description,p.weeks,content,p.rest_days_per_week) THEN RETURN v.id; END IF;
 INSERT INTO public.program_versions(program_id,version,name,weeks,items) VALUES (_program,1,p.name,p.weeks,'[]') RETURNING id INTO result;
 RETURN result;
END $$;

-- Same as 20261128120000, with the weekly limit read from the member's active version.
CREATE OR REPLACE VIEW public.member_activity_days WITH (security_invoker = true) AS
  SELECT member_id, (started_at AT TIME ZONE 'Africa/Cairo')::date AS activity_date
  FROM public.workout_sessions WHERE finished_at IS NOT NULL AND origin = 'native'
  UNION SELECT member_id, log_date FROM public.food_logs
  UNION SELECT member_id, shield_date FROM public.streak_shields
  UNION SELECT s.member_id, g.d::date
  FROM public.program_schedules s
  JOIN public.program_assignments a ON a.id = s.assignment_id AND a.active
  JOIN public.program_versions v ON v.id = a.program_version_id
  CROSS JOIN LATERAL generate_series(
    s.start_date,
    LEAST(s.start_date + v.weeks * 7 - 1, (now() AT TIME ZONE 'Africa/Cairo')::date),
    interval '1 day'
  ) g(d)
  WHERE s.mode = 'calendar'
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v.items) i
      WHERE (i->>'week')::int = (g.d::date - s.start_date) / 7 + 1
        AND (i->>'day')::int = (g.d::date - s.start_date) % 7 + 1
    )
  UNION SELECT r.member_id, r.d FROM (
    SELECT w.member_id, g.d::date AS d, k.lim,
      row_number() OVER (PARTITION BY w.member_id, w.week ORDER BY g.d) AS n
    FROM (
      SELECT DISTINCT member_id,
        date_trunc('week', (started_at AT TIME ZONE 'Africa/Cairo')::date)::date AS week
      FROM public.workout_sessions WHERE finished_at IS NOT NULL AND origin = 'native'
    ) w
    CROSS JOIN LATERAL (
      SELECT coalesce(max(v.rest_days_per_week), 3) AS lim
      FROM public.program_assignments a
      JOIN public.program_versions v ON v.id = a.program_version_id
      WHERE a.member_id = w.member_id AND a.active
    ) k
    CROSS JOIN LATERAL generate_series(
      w.week, LEAST(w.week + 6, (now() AT TIME ZONE 'Africa/Cairo')::date), interval '1 day'
    ) g(d)
    WHERE NOT EXISTS (
        SELECT 1 FROM public.program_schedules s
        JOIN public.program_assignments a ON a.id = s.assignment_id AND a.active
        WHERE s.member_id = w.member_id AND s.mode = 'calendar'
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.workout_sessions x
        WHERE x.member_id = w.member_id AND x.finished_at IS NOT NULL AND x.origin = 'native'
          AND (x.started_at AT TIME ZONE 'Africa/Cairo')::date = g.d::date
      )
      AND NOT EXISTS (SELECT 1 FROM public.food_logs f WHERE f.member_id = w.member_id AND f.log_date = g.d::date)
      AND NOT EXISTS (SELECT 1 FROM public.streak_shields x WHERE x.member_id = w.member_id AND x.shield_date = g.d::date)
  ) r WHERE r.n <= r.lim;
