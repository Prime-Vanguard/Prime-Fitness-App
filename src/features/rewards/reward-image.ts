import { supabase } from "@/integrations/supabase/client";

/** Public link for a reward image; the bucket is public-read so the Shop loads it directly. */
export const rewardImageUrl = (path: string) =>
  supabase.storage.from("reward-images").getPublicUrl(path).data.publicUrl;
