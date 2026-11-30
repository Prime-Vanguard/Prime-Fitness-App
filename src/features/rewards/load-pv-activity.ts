import { supabase } from "@/integrations/supabase/client";

/** PV tasks, rewards and the member's latest claims and requests for the Shop and Earn tabs. */
export async function loadPvActivity(userId: string) {
  const [tasks, claims, rewards, reds, waiting] = await Promise.all([
    supabase.from("pv_tasks").select("*").eq("active", true).order("points"),
    supabase
      .from("pv_claims")
      .select("id,task_id,status,review_note,created_at,pv_tasks(title_en,title_ar,points)")
      .eq("member_id", userId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase.from("rewards").select("*").eq("active", true).order("cost_pv"),
    supabase
      .from("redemptions")
      .select("id,status,review_note,cost_pv,created_at,rewards(title_en,title_ar)")
      .eq("member_id", userId)
      .order("created_at", { ascending: false })
      .limit(20),
    // Every pending claim, not only the 20 listed, so no task offers a duplicate claim.
    supabase.from("pv_claims").select("task_id").eq("member_id", userId).eq("status", "pending"),
  ]);
  if (waiting.error) throw waiting.error;
  if (rewards.error) throw rewards.error;
  if (reds.error) throw reds.error;
  if (tasks.error) throw tasks.error;
  if (claims.error) throw claims.error;
  return {
    tasks: tasks.data,
    claims: claims.data,
    rewards: rewards.data,
    reds: reds.data,
    pending: new Set(waiting.data.map((c) => c.task_id)),
  };
}

export type PvActivity = Awaited<ReturnType<typeof loadPvActivity>>;
