-- Friends and pod workout feed: members share a finished native workout as a post
-- (a server-built snapshot, never body data) and react with Respect or Fire.
-- All reads and writes go through public.feed_action; the tables have no REST grants.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

ALTER TABLE public.social_accounts ADD COLUMN feed_auto_share boolean NOT NULL DEFAULT false;

CREATE TABLE public.workout_posts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 session_id uuid NOT NULL UNIQUE REFERENCES public.workout_sessions(id) ON DELETE CASCADE,
 audience text NOT NULL CHECK(audience IN ('friends','pod','both')),
 summary jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz
);
CREATE INDEX workout_posts_member_time_idx ON public.workout_posts(member_id,created_at DESC,id DESC);
CREATE TABLE public.workout_post_reactions(
 post_id uuid REFERENCES public.workout_posts(id) ON DELETE CASCADE,
 member_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('respect','fire')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(post_id,member_id)
);
CREATE INDEX workout_post_reactions_member_idx ON public.workout_post_reactions(member_id);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['workout_posts','workout_post_reactions'] LOOP EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);END LOOP;END $$;

-- Who may see a post: the author; accepted friends (active, not blocked) for
-- friends/both; members sharing a pod with an opted-in author for pod/both.
CREATE FUNCTION private.can_see_post(_viewer uuid,_author uuid,_audience text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT _viewer=_author OR (
  private.is_active(_viewer) AND private.is_active(_author) AND NOT private.social_blocked(_viewer,_author) AND (
   (_audience IN ('friends','both') AND private.social_friends(_viewer,_author))
   OR (_audience IN ('pod','both') AND EXISTS(SELECT 1 FROM public.profiles WHERE id=_author AND pod_feed_opt_in)
    AND EXISTS(SELECT 1 FROM public.pods p WHERE
     (p.leader_id=_viewer OR EXISTS(SELECT 1 FROM public.pod_members m WHERE m.pod_id=p.id AND m.member_id=_viewer))
     AND (p.leader_id=_author OR EXISTS(SELECT 1 FROM public.pod_members m WHERE m.pod_id=p.id AND m.member_id=_author))))
  ))
$$;
REVOKE ALL ON FUNCTION private.can_see_post(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

-- The post snapshot, built from stored sets so a client cannot invent numbers.
-- Volume, working sets and bests follow the app's debrief rules (setMetrics, Epley).
CREATE FUNCTION private.workout_post_summary(_session uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH s AS (SELECT * FROM public.workout_sessions WHERE id=_session),
 l AS (
  SELECT x.*, CASE WHEN x.set_role='working' AND x.logging_mode='weighted_reps' AND x.side='bilateral' AND x.load_convention='external_total' AND x.weight_kg>0 AND x.reps>0
   THEN CASE WHEN x.reps=1 THEN x.weight_kg ELSE round(x.weight_kg*(1+x.reps/30.0),1) END END AS est
  FROM public.set_logs x WHERE x.session_id=_session
 ),
 e AS (
  SELECT l.exercise_id,min(l.created_at) AS first_at,
   sum(CASE WHEN l.set_role='working' THEN CASE WHEN l.side<>'bilateral' THEN 0.5 ELSE 1 END ELSE 0 END) AS sets,
   (array_agg(jsonb_build_object('weight_kg',l.weight_kg,'reps',l.reps) ORDER BY l.est DESC NULLS LAST,l.created_at) FILTER (WHERE l.est IS NOT NULL))[1] AS best,
   max(l.est) AS best_est
  FROM l GROUP BY l.exercise_id
 )
 SELECT jsonb_build_object(
  'title',left(coalesce(nullif(btrim(s.title),''),'Workout'),150),
  'finished_at',s.finished_at,
  'duration_seconds',CASE WHEN s.time_precision='date' THEN NULL ELSE greatest(0,extract(epoch FROM s.finished_at-s.started_at))::int END,
  'volume_kg',(SELECT round(coalesce(sum(CASE WHEN set_role='warmup' OR logging_mode='timed' THEN 0 ELSE coalesce(weight_kg,0)*coalesce(reps,0)*CASE WHEN load_convention='per_hand' AND side='bilateral' THEN 2 ELSE 1 END END),0)) FROM l),
  'working_sets',(SELECT coalesce(sum(CASE WHEN set_role='working' THEN CASE WHEN side<>'bilateral' THEN 0.5 ELSE 1 END ELSE 0 END),0) FROM l),
  'hold_seconds',(SELECT coalesce(sum(CASE WHEN logging_mode='timed' AND set_role<>'warmup' THEN coalesce(duration_seconds,0) ELSE 0 END),0) FROM l),
  'exercise_count',(SELECT count(*) FROM e),
  'exercises',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'exercise_id',e.exercise_id,'name_en',x.name_en,'name_ar',x.name_ar,'sets',e.sets,'best',e.best,
    -- A new best beats every earlier finished session; a first attempt is not one.
    'new_best',coalesce(e.best_est>(
     SELECT max(CASE WHEN p.reps=1 THEN p.weight_kg ELSE round(p.weight_kg*(1+p.reps/30.0),1) END)
     FROM public.set_logs p JOIN public.workout_sessions w ON w.id=p.session_id
     WHERE p.member_id=s.member_id AND p.exercise_id=e.exercise_id AND p.session_id<>_session
      AND w.finished_at IS NOT NULL AND w.finished_at<s.finished_at
      AND p.set_role='working' AND p.logging_mode='weighted_reps' AND p.side='bilateral' AND p.load_convention='external_total' AND p.weight_kg>0 AND p.reps>0),false)
   ) ORDER BY e.first_at) FROM (SELECT * FROM e ORDER BY first_at LIMIT 12) e JOIN public.exercises x ON x.id=e.exercise_id),'[]')
 ) FROM s
$$;
REVOKE ALL ON FUNCTION private.workout_post_summary(uuid) FROM PUBLIC,anon,authenticated;

-- Creates or re-audiences the one post for a session. Callers check ownership.
CREATE FUNCTION private.publish_workout_post(_member uuid,_session uuid,_audience text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE post uuid;
BEGIN
 IF _audience NOT IN ('friends','pod','both') THEN RAISE EXCEPTION 'Choose who can see this workout';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.workout_sessions WHERE id=_session AND member_id=_member AND finished_at IS NOT NULL AND origin='native')
  OR NOT EXISTS(SELECT 1 FROM public.set_logs WHERE session_id=_session AND set_role='working' AND (reps>0 OR duration_seconds>0)) THEN
  RAISE EXCEPTION 'Only your finished workouts can be shared';
 END IF;
 INSERT INTO public.workout_posts(member_id,session_id,audience,summary) VALUES(_member,_session,_audience,private.workout_post_summary(_session))
 -- A re-share rebuilds the snapshot; an undeleted post moves to the top of the feed.
 ON CONFLICT(session_id) DO UPDATE SET audience=EXCLUDED.audience,summary=EXCLUDED.summary,deleted_at=NULL,
  created_at=CASE WHEN public.workout_posts.deleted_at IS NULL THEN public.workout_posts.created_at ELSE now() END
 RETURNING id INTO post;
 RETURN post;
END $$;
REVOKE ALL ON FUNCTION private.publish_workout_post(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.feed_action(_op text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid=auth.uid(); post public.workout_posts; lim int; before_at timestamptz; before_id uuid; result jsonb;
BEGIN
 IF actor IS NULL OR NOT private.is_active(actor) OR NOT private.training_enabled('social') OR _op IS NULL OR octet_length(coalesce(_data,'{}')::text)>2000 THEN RAISE EXCEPTION 'Active social access required';END IF;
 IF _op='share' THEN
  PERFORM private.feature_allowance('feed-share',30);
  RETURN jsonb_build_object('id',private.publish_workout_post(actor,(_data->>'session_id')::uuid,_data->>'audience'));
 ELSIF _op='unshare' THEN
  PERFORM private.feature_allowance('feed-share',30);
  UPDATE public.workout_posts SET deleted_at=now() WHERE id=(_data->>'post_id')::uuid AND member_id=actor AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Post unavailable';END IF;
  RETURN '{}';
 ELSIF _op='auto_share' THEN
  IF jsonb_typeof(_data->'on') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Choose on or off';END IF;
  UPDATE public.social_accounts SET feed_auto_share=(_data->>'on')::boolean WHERE member_id=actor;
  RETURN jsonb_build_object('on',(_data->>'on')::boolean);
 ELSIF _op='react' THEN
  PERFORM private.feature_allowance('feed-react',300);
  SELECT * INTO post FROM public.workout_posts WHERE id=(_data->>'post_id')::uuid AND deleted_at IS NULL;
  IF post.id IS NULL OR post.member_id=actor OR NOT private.can_see_post(actor,post.member_id,post.audience) THEN RAISE EXCEPTION 'Post unavailable';END IF;
  IF _data->>'kind' IS NULL THEN DELETE FROM public.workout_post_reactions WHERE post_id=post.id AND member_id=actor;
  ELSE
   INSERT INTO public.workout_post_reactions(post_id,member_id,kind) VALUES(post.id,actor,_data->>'kind')
   ON CONFLICT(post_id,member_id) DO UPDATE SET kind=EXCLUDED.kind,created_at=now();
  END IF;
  RETURN '{}';
 ELSIF _op='list' THEN
  PERFORM private.feature_allowance('feed-read',600);
  lim=least(greatest(coalesce((_data->>'limit')::int,20),1),20);
  before_at=(_data->>'before_at')::timestamptz; before_id=(_data->>'before_id')::uuid;
  -- Candidate authors first, so the post scan uses (member_id, created_at).
  WITH authors AS (
   SELECT actor AS id
   UNION SELECT CASE WHEN f.a=actor THEN f.b ELSE f.a END FROM public.friendships f WHERE actor IN (f.a,f.b) AND f.status='accepted'
   UNION SELECT m2.member_id FROM public.pod_members m1 JOIN public.pod_members m2 ON m2.pod_id=m1.pod_id WHERE m1.member_id=actor
   UNION SELECT p.leader_id FROM public.pod_members m JOIN public.pods p ON p.id=m.pod_id WHERE m.member_id=actor AND p.leader_id IS NOT NULL
   UNION SELECT m.member_id FROM public.pods p JOIN public.pod_members m ON m.pod_id=p.id WHERE p.leader_id=actor
  ), page AS (
   SELECT w.* FROM authors a CROSS JOIN LATERAL (
    SELECT * FROM public.workout_posts w WHERE w.member_id=a.id AND w.deleted_at IS NULL
     AND (before_at IS NULL OR (w.created_at,w.id)<(before_at,before_id))
     AND private.can_see_post(actor,w.member_id,w.audience)
    ORDER BY w.created_at DESC,w.id DESC LIMIT lim+1) w
   ORDER BY w.created_at DESC,w.id DESC LIMIT lim+1
  )
  SELECT jsonb_build_object(
   'posts',coalesce(jsonb_agg(jsonb_build_object(
     'id',p.id,'member_id',p.member_id,'author',left(coalesce(pr.display_name,'Member'),100),'mine',p.member_id=actor,
     'audience',CASE WHEN p.member_id=actor THEN p.audience END,'created_at',p.created_at,'summary',p.summary,
     'respect',(SELECT count(*) FROM public.workout_post_reactions r WHERE r.post_id=p.id AND r.kind='respect'),
     'fire',(SELECT count(*) FROM public.workout_post_reactions r WHERE r.post_id=p.id AND r.kind='fire'),
     'reaction',(SELECT r.kind FROM public.workout_post_reactions r WHERE r.post_id=p.id AND r.member_id=actor)
    ) ORDER BY p.created_at DESC,p.id DESC) FILTER (WHERE p.n<=lim),'[]'),
   'more',count(*)>lim,
   'auto_share',(SELECT feed_auto_share FROM public.social_accounts WHERE member_id=actor)
  ) INTO result
  FROM (SELECT page.*,row_number() OVER (ORDER BY created_at DESC,id DESC) n FROM page) p
  LEFT JOIN public.profiles pr ON pr.id=p.member_id;
  RETURN result;
 END IF;
 RAISE EXCEPTION 'Unknown feed operation';
END $$;
REVOKE ALL ON FUNCTION private.feed_action(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.feed_action(text,jsonb) TO authenticated;
CREATE FUNCTION public.feed_action(_op text,_data jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.feed_action(_op,_data) $$;
REVOKE ALL ON FUNCTION public.feed_action(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.feed_action(text,jsonb) TO authenticated;

-- Auto-share: members who turn it on post each finished native workout to friends and pod.
CREATE FUNCTION private.auto_share_workout() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF OLD.finished_at IS NULL AND NEW.finished_at IS NOT NULL AND NEW.origin='native'
  AND private.training_enabled('social') AND private.is_active(NEW.member_id)
  AND EXISTS(SELECT 1 FROM public.social_accounts WHERE member_id=NEW.member_id AND feed_auto_share)
  AND EXISTS(SELECT 1 FROM public.set_logs WHERE session_id=NEW.id AND set_role='working' AND (reps>0 OR duration_seconds>0)) THEN
  PERFORM private.publish_workout_post(NEW.member_id,NEW.id,'both');
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.auto_share_workout() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER auto_share_workout AFTER UPDATE OF finished_at ON public.workout_sessions FOR EACH ROW EXECUTE FUNCTION private.auto_share_workout();
