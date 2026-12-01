import { supabase } from "@/integrations/supabase/client";
import { beginMemberRead } from "@/hooks/use-member-data";
import { cacheNutritionWindow } from "@/features/offline/member-store";
import { offlineHistoryStart } from "@/features/offline/offline-window";
import { fetchAll } from "@/lib/pagination";
import { weekStart } from "@/features/rewards/streaks";

/** Today's week of workouts, the nutrition window, targets and open items, in one read. */
export async function loadToday(userId: string, today: string, offline: boolean) {
  const cacheToken = offline ? await beginMemberRead(userId) : {};
  const since = new Date(
    new Date(`${weekStart(today)}T00:00:00Z`).getTime() - 86400000,
  ).toISOString();
  const [sessions, food, water, targets, body, claims, open] = await Promise.all([
    fetchAll(
      (from, to) =>
        supabase
          .from("workout_sessions")
          .select("id,started_at")
          .eq("member_id", userId)
          .eq("origin", "native")
          .not("finished_at", "is", null)
          .gte("started_at", since)
          .order("started_at")
          .order("id")
          .range(from, to),
      (r) => r.id,
    ),
    fetchAll(
      (from, to) =>
        supabase
          .from("food_logs")
          .select("*")
          .eq("member_id", userId)
          .gte("log_date", offlineHistoryStart(today))
          .lte("log_date", today)
          .order("log_date")
          .order("id")
          .range(from, to),
      (r) => r.id,
    ),
    fetchAll(
      (from, to) =>
        supabase
          .from("water_logs")
          .select("*")
          .eq("member_id", userId)
          .gte("log_date", offlineHistoryStart(today))
          .lte("log_date", today)
          .order("id")
          .range(from, to),
      (r) => r.id,
    ),
    supabase.from("nutrition_targets").select("*").eq("member_id", userId).maybeSingle(),
    supabase
      .from("body_measurements")
      .select("measured_on")
      .eq("member_id", userId)
      .gte("measured_on", weekStart(today)),
    supabase
      .from("pv_claims")
      .select("id", { count: "exact", head: true })
      .eq("member_id", userId)
      .in("status", ["pending", "needs_info"]),
    supabase
      .from("workout_sessions")
      .select("id")
      .eq("member_id", userId)
      .is("finished_at", null)
      .limit(1)
      .maybeSingle(),
  ]);
  for (const r of [targets, body, claims, open]) if (r.error) throw r.error;
  if (offline)
    await cacheNutritionWindow(
      userId,
      food,
      water,
      { from: offlineHistoryStart(today), to: today },
      targets.data,
      cacheToken,
    );
  return {
    sessions,
    food,
    water,
    targets: targets.data,
    body: body.data!,
    pending: claims.count ?? 0,
    open: open.data,
  };
}

/** Days with rewarded activity up to today, newest first, for the streak. */
export function loadActivityDays(userId: string, today: string) {
  return fetchAll(
    (from, to) =>
      supabase
        .from("member_activity_days")
        .select("activity_date")
        .eq("member_id", userId)
        .lte("activity_date", today)
        .order("activity_date", { ascending: false })
        .range(from, to),
    (r) => r.activity_date ?? "",
  );
}

/** This week's server-counted quest progress and paid rewards. */
export async function loadWeeklyQuests() {
  const result = await supabase.rpc("my_weekly_quests");
  if (result.error) throw result.error;
  return Array.isArray(result.data) ? result.data : [];
}
