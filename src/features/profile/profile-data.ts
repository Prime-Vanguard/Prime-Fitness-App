import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";

/** Finished workouts and earned badges, as counts. */
export async function loadProfileStats(userId: string) {
  const [w, b] = await Promise.all([
    supabase
      .from("workout_sessions")
      .select("id", { count: "exact", head: true })
      .eq("member_id", userId)
      .not("finished_at", "is", null),
    supabase
      .from("member_badges")
      .select("badge_code", { count: "exact", head: true })
      .eq("member_id", userId),
  ]);
  return { workouts: w.count ?? 0, badges: b.count ?? 0 };
}

/** Returns the raw response so the caller can tell a lost connection from a rejection. */
export function updateProfileSettings(userId: string, patch: TablesUpdate<"profiles">) {
  return supabase.from("profiles").update(patch).eq("id", userId).select("id").maybeSingle();
}

/** Uploads the new avatar, points the profile at it, then removes the old photo. */
export async function replaceAvatar(userId: string, image: Blob, previousPath?: string | null) {
  const path = `${userId}/avatar-${Date.now()}.jpg`;
  const up = await supabase.storage
    .from("progress-photos")
    .upload(path, image, { contentType: "image/jpeg" });
  if (up.error) throw up.error;
  const { error } = await supabase.from("profiles").update({ avatar_url: path }).eq("id", userId);
  if (error) {
    // Don't leave an unreferenced photo in storage.
    await supabase.storage.from("progress-photos").remove([path]);
    throw error;
  }
  if (previousPath) await supabase.storage.from("progress-photos").remove([previousPath]);
}

/** A one-hour link to the private avatar photo. */
export function signAvatar(path: string) {
  return supabase.storage.from("progress-photos").createSignedUrl(path, 3600);
}

export function changePassword(password: string) {
  return supabase.auth.updateUser({ password });
}
