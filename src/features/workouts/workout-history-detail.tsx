import { qk } from "@/lib/query-keys";
import { displayName } from "@/features/exercises/exercise-name";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadWorkoutHistoryDetails } from "@/features/workouts/workout-history-data";
import { OfflineHistoryUnavailableError } from "@/features/workouts/workout-history-cache";
import type { Tables } from "@/integrations/supabase/types";
import {
  exerciseWithSnapshot,
  type ExerciseGuidance,
} from "@/features/exercises/exercise-guidance";
import { trainingLabel } from "@/features/programs/training-labels";
import { displayWeight, formatMeasure, weightUnit, type Units } from "@/lib/units";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { ExerciseThumbnail } from "@/features/exercises/exercise-thumbnail";
import { ExerciseDetail } from "@/features/exercises/exercise-discovery";
import { completionFromSets } from "@/features/workouts/workout-completion";
import { WorkoutShareCard } from "@/features/workouts/workout-share-card";
import { PostToFeed } from "@/features/social/post-to-feed";

export function WorkoutHistoryDetail({
  memberId,
  sessionId,
  session,
  exercises,
  guidanceEnabled,
  units,
}: {
  memberId: string;
  sessionId: string;
  session?: {
    title: string | null;
    started_at: string;
    finished_at: string;
    time_precision: string;
    activity_date: string | null;
    /** Only in-app workouts can be posted; imports have no live sets. */
    origin?: string;
  };
  exercises: ExerciseGuidance[];
  guidanceEnabled: boolean;
  units: Units;
}) {
  const { locale, l } = useI18n();
  const [detail, setDetail] = useState<ExerciseGuidance | null>(null);
  const { data, isPending, error, refetch } = useQuery({
    queryKey: qk.workoutHistoryDetail(memberId, sessionId),
    retry: 0,
    networkMode: "always",
    queryFn: ({ signal }) => loadWorkoutHistoryDetails(memberId, sessionId, signal),
  });
  if (isPending)
    return (
      <p role="status" className="p-3">
        {l("Loading workout details…", "جارٍ تحميل تفاصيل الجلسة…")}
      </p>
    );
  if (error)
    return (
      <div role="alert" className="p-3">
        {error instanceof OfflineHistoryUnavailableError
          ? l(
              "These workout details have not been downloaded. Connect and refresh your offline download in Profile.",
              "لم يتم تنزيل تفاصيل هذه الجلسة. اتصل وحدّث التنزيل دون اتصال في الملف الشخصي.",
            )
          : l("Could not load workout details.", "تعذر تحميل تفاصيل الجلسة.")}
        <Button variant="outline" onClick={() => void refetch()}>
          {l("Retry details", "إعادة تحميل التفاصيل")}
        </Button>
      </div>
    );
  const catalogue = new Map(exercises.map((e) => [e.id, e]));
  const groups = new Map<string, { exercise: ExerciseGuidance; sets: Tables<"set_logs">[] }>();
  for (const slot of data?.slots ?? [])
    groups.set(slot.id, {
      exercise: exerciseWithSnapshot(
        slot.exercise_id,
        slot.snapshot,
        catalogue.get(slot.exercise_id),
      ),
      sets: [],
    });
  for (const set of data?.sets ?? []) {
    // Unlinked legacy rows stay separate; never attach them to an arbitrary repeated slot.
    const key =
      set.workout_exercise_id && groups.has(set.workout_exercise_id)
        ? set.workout_exercise_id
        : `legacy:${set.exercise_id}:${set.logging_mode}:${set.load_convention}`;
    if (!groups.has(key))
      groups.set(key, {
        exercise: exerciseWithSnapshot(
          set.exercise_id,
          {
            logging_mode: set.logging_mode,
            load_convention: set.load_convention,
          },
          catalogue.get(set.exercise_id),
        ),
        sets: [],
      });
    groups.get(key)!.sets.push(set);
  }
  const receipt =
    session && groups.size > 0
      ? completionFromSets(
          {
            id: sessionId,
            title: session.title,
            startedAt: session.started_at,
            finishedAt: session.finished_at,
          },
          (data?.sets ?? []).map((set) => ({ ...set, slot: set.workout_exercise_id ?? "" })),
          [...groups.values()].map((group) => group.exercise),
        )
      : null;
  return (
    <div className="mt-3 space-y-3 border-t border-border pt-3">
      {!groups.size && (
        <p className="text-muted-foreground">
          {l("No recorded exercises.", "لا توجد تمارين مسجلة.")}
        </p>
      )}
      {[...groups].map(([id, group]) => {
        const name = displayName(
          (locale === "ar" && group.exercise.name_ar) || group.exercise.name_en,
        );
        return (
          <section
            key={id}
            className="min-w-0 rounded-lg border border-border bg-background p-3"
            aria-label={name}
          >
            <div className="flex items-center gap-3">
              <ExerciseThumbnail
                exercise={group.exercise}
                name={name}
                enabled={guidanceEnabled}
                onOpen={() => setDetail(group.exercise)}
              />
              <div className="min-w-0">
                <h3 className="break-words font-semibold">{name}</h3>
                <p className="text-xs text-muted-foreground">
                  {trainingLabel(group.exercise.load_convention ?? "external_total", locale)}
                </p>
              </div>
            </div>
            {!group.sets.length && (
              <p className="mt-2 text-muted-foreground">
                {l("No recorded sets.", "لا توجد مجموعات مسجلة.")}
              </p>
            )}
            {/* Compact set tiles match the ledger composition; very narrow screens retain one column. */}
            <ol className="mt-3 grid gap-2 min-[360px]:grid-cols-2">
              {group.sets.map((set) => (
                <li key={set.id} className="min-w-0 rounded-md bg-card p-2 text-xs leading-5">
                  <p className="flex flex-wrap gap-x-2">
                    <span>
                      {l("Set", "مجموعة")} {set.set_number} ·{" "}
                      {trainingLabel(set.set_role ?? "working", locale)}
                    </span>
                    {set.side && set.side !== "bilateral" && (
                      <span>{trainingLabel(set.side, locale)}</span>
                    )}
                    {set.root_set_id && (
                      <span>
                        {l("Drop segment", "جزء تنازلي")} {set.segment_index}
                      </span>
                    )}
                  </p>
                  <p className="tabular-nums">
                    {set.logging_mode === "timed"
                      ? `${set.duration_seconds ?? "—"} ${l("sec", "ث")}`
                      : `${set.reps ?? "—"} ${l("reps", "تكرار")}`}
                    {set.weight_kg !== null &&
                      set.weight_kg !== undefined &&
                      ` · ${formatMeasure(displayWeight(set.weight_kg, units))} ${weightUnit(units)}`}
                    {set.rpe !== null && set.rpe !== undefined && ` · RPE ${set.rpe}`}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      {receipt && session && (
        <WorkoutShareCard
          receipt={receipt}
          memberId={memberId}
          units={units}
          activityDate={
            session.time_precision === "date"
              ? (session.activity_date ?? session.finished_at.slice(0, 10))
              : null
          }
        />
      )}
      {receipt && session && session.origin !== "import" && receipt.workingSets > 0 && (
        <PostToFeed userId={memberId} sessionId={sessionId} />
      )}
      {detail && guidanceEnabled && (
        <ExerciseDetail
          key={detail.id}
          exercise={detail}
          startMedia
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}
