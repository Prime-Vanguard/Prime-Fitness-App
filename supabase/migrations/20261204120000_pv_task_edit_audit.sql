-- Roadmap 2.3: admins edit PV task title, description and points.
-- Edits never change approved claims: approval copies the points onto pv_ledger.
-- Each edit that changes content writes one audit_log row with the old and new values.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.pv_tasks
  ADD CONSTRAINT pv_tasks_description_length CHECK (char_length(description) <= 1000) NOT VALID;
ALTER TABLE public.pv_tasks VALIDATE CONSTRAINT pv_tasks_description_length;

CREATE FUNCTION private.audit_pv_task_edit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.audit_log (actor_id, action, target_type, target_id, details)
  VALUES (
    (SELECT auth.uid()), 'pv_task_edited', 'pv_tasks', NEW.id::text,
    jsonb_build_object(
      'before', jsonb_build_object('title_en', OLD.title_en, 'title_ar', OLD.title_ar,
                                   'description', OLD.description, 'points', OLD.points),
      'after', jsonb_build_object('title_en', NEW.title_en, 'title_ar', NEW.title_ar,
                                  'description', NEW.description, 'points', NEW.points)));
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.audit_pv_task_edit() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER audit_pv_task_edit
AFTER UPDATE OF title_en, title_ar, description, points ON public.pv_tasks
FOR EACH ROW
WHEN (
  OLD.title_en IS DISTINCT FROM NEW.title_en OR OLD.title_ar IS DISTINCT FROM NEW.title_ar
  OR OLD.description IS DISTINCT FROM NEW.description OR OLD.points IS DISTINCT FROM NEW.points
)
EXECUTE FUNCTION private.audit_pv_task_edit();
