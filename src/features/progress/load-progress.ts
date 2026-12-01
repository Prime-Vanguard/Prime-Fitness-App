import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/pagination";
import { historyDateFilter } from "@/features/programs/training-search";
import { weekStart } from "@/features/rewards/streaks";

/** Finished workouts, logged sets and this week's workouts, as counts only. */
export async function loadProgressOverview(userId: string, today: string) {
  const [workouts, sets, weekly] = await Promise.all([
    supabase
      .from("workout_sessions")
      .select("id", { count: "exact", head: true })
      .eq("member_id", userId)
      .not("finished_at", "is", null),
    supabase
      .from("set_logs")
      .select("id,workout_sessions!inner(finished_at,origin,activity_date,title)", {
        count: "exact",
        head: true,
      })
      .eq("member_id", userId)
      .not("workout_sessions.finished_at", "is", null),
    supabase
      .from("workout_sessions")
      .select("id", { count: "exact", head: true })
      .eq("member_id", userId)
      .not("finished_at", "is", null)
      .or(historyDateFilter(weekStart(today))!),
  ]);
  for (const result of [workouts, sets, weekly]) if (result.error) throw result.error;
  return { workouts: workouts.count ?? 0, sets: sets.count ?? 0, weekly: weekly.count ?? 0 };
}

/** Every finished set with its session and exercise snapshot, plus exercise names. */
export async function loadStrengthHistory(userId: string) {
  const [sets, exercises] = await Promise.all([
    fetchAll(
      (from, to) =>
        supabase
          .from("set_logs")
          .select(
            "*,workout_sessions!inner(finished_at,origin,activity_date,title),workout_exercises(snapshot)",
          )
          .eq("member_id", userId)
          .not("workout_sessions.finished_at", "is", null)
          .order("created_at")
          .order("id")
          .range(from, to),
      (r) => r.id,
    ),
    fetchAll(
      (from, to) =>
        supabase.from("exercises").select("id,name_en,name_ar").order("id").range(from, to),
      (r) => r.id,
    ),
  ]);
  return { sets, exercises };
}
