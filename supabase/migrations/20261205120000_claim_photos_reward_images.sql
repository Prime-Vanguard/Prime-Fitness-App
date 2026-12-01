-- Roadmap 2.4: optional photo proof on PV claims, and an image on each reward.
SET LOCAL lock_timeout = '5s';

-- Claim proofs live in their own table: decided claims are locked, but their photos must be removable.
CREATE TABLE public.pv_claim_photos (
  claim_id uuid PRIMARY KEY REFERENCES public.pv_claims(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  path text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pv_claim_photos_path CHECK (path = member_id::text || '/' || claim_id::text || '.jpg')
);
CREATE INDEX pv_claim_photos_member_idx ON public.pv_claim_photos(member_id);
ALTER TABLE public.pv_claim_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pv_claim_photos FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.pv_claim_photos TO authenticated;
GRANT INSERT (claim_id, member_id, path) ON public.pv_claim_photos TO authenticated;
GRANT ALL ON public.pv_claim_photos TO service_role;

CREATE POLICY "claim photos read" ON public.pv_claim_photos FOR SELECT TO authenticated
  USING (member_id = (SELECT auth.uid()) OR (SELECT private.is_admin((SELECT auth.uid()))));
CREATE POLICY "claim photos own pending insert" ON public.pv_claim_photos FOR INSERT TO authenticated
  WITH CHECK (
    member_id = (SELECT auth.uid())
    AND (SELECT private.is_active((SELECT auth.uid())))
    AND EXISTS (
      SELECT 1 FROM public.pv_claims c
      WHERE c.id = claim_id AND c.member_id = (SELECT auth.uid()) AND c.status = 'pending'
    )
  );
-- Removable 30 days after the decision; the admin review queue does the removal.
CREATE POLICY "claim photos expired delete" ON public.pv_claim_photos FOR DELETE TO authenticated
  USING (
    (SELECT private.is_admin((SELECT auth.uid())))
    AND (SELECT private.is_active((SELECT auth.uid())))
    AND EXISTS (
      SELECT 1 FROM public.pv_claims c
      WHERE c.id = claim_id AND c.status IN ('approved', 'rejected')
        AND c.reviewed_at < now() - interval '30 days'
    )
  );

-- File first, then the row, so a photo is never left without a record pointing at it.
-- A direct delete skips rows whose file is still stored, so cleanup batches never stall on one file.
-- A cascade (claim or member deletion) is refused instead: remove the member's proof files first,
-- as with progress photos, or the files would be left behind unreadable.
CREATE FUNCTION private.require_claim_photo_removed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'pv-claim-photos' AND name = OLD.path) THEN
    IF pg_trigger_depth() > 1 THEN
      RAISE EXCEPTION 'Remove the stored claim photo files before deleting this member or claim';
    END IF;
    RETURN NULL;
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION private.require_claim_photo_removed() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_claim_photo_removed BEFORE DELETE ON public.pv_claim_photos
FOR EACH ROW EXECUTE FUNCTION private.require_claim_photo_removed();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('pv-claim-photos', 'pv-claim-photos', false, 10485760, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Visibility follows pv_claim_photos RLS: the member who claimed, and admins.
CREATE POLICY "pv claim photos read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'pv-claim-photos' AND EXISTS (
    SELECT 1 FROM public.pv_claim_photos p WHERE p.path = name
  ));
CREATE POLICY "pv claim photos own upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'pv-claim-photos' AND (SELECT private.is_active((SELECT auth.uid()))) AND EXISTS (
    SELECT 1 FROM public.pv_claim_photos p JOIN public.pv_claims c ON c.id = p.claim_id
    WHERE p.path = name AND p.member_id = (SELECT auth.uid()) AND c.status = 'pending'
  ));
CREATE POLICY "pv claim photos expired delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'pv-claim-photos'
    AND (SELECT private.is_admin((SELECT auth.uid())))
    AND (SELECT private.is_active((SELECT auth.uid())))
    AND EXISTS (
      SELECT 1 FROM public.pv_claim_photos p JOIN public.pv_claims c ON c.id = p.claim_id
      WHERE p.path = name AND c.status IN ('approved', 'rejected')
        AND c.reviewed_at < now() - interval '30 days'
    ));

-- Reward images: public read so the Shop loads them directly; only active admins write.
ALTER TABLE public.rewards ADD COLUMN image_path text;
ALTER TABLE public.rewards ADD CONSTRAINT rewards_image_path
  CHECK (image_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.jpg$')) NOT VALID;
ALTER TABLE public.rewards VALIDATE CONSTRAINT rewards_image_path;
ALTER TABLE public.rewards ADD CONSTRAINT rewards_description_length
  CHECK (char_length(description) <= 500) NOT VALID;
ALTER TABLE public.rewards VALIDATE CONSTRAINT rewards_description_length;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('reward-images', 'reward-images', true, 10485760, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "reward images admin read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'reward-images' AND (SELECT private.is_admin((SELECT auth.uid()))));
CREATE POLICY "reward images admin upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'reward-images'
    AND (SELECT private.is_admin((SELECT auth.uid())))
    AND (SELECT private.is_active((SELECT auth.uid()))));
CREATE POLICY "reward images admin delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'reward-images'
    AND (SELECT private.is_admin((SELECT auth.uid())))
    AND (SELECT private.is_active((SELECT auth.uid()))));
