import type { Workout } from "@/features/workouts/workout-store";
import { workingCount } from "@/features/workouts/workout-editor";
import { setMetrics, type SetDetails } from "@/features/programs/training-model";
import type { Exercise } from "@/features/programs/training-tools-data";
import { MUSCLES, muscleVolume, type Muscle } from "@/features/progress/muscle-volume";
import { personalRecords } from "@/features/progress/records";

/** A device-only presentation receipt, never evidence for rewards or progression. */
export type WorkoutCompletion = {
  id: string;
  title: string | null;
  startedAt: string;
  finishedAt: string;
  durationSeconds: number;
  exercises: number;
  loggedSets: number;
  workingSets: number;
  volumeKg: number;
  holdSeconds: number;
  // Optional so receipts saved before these fields existed still render.
  muscles?: { muscle: Muscle; sets: number }[];
  repRanges?: { strength: number; hypertrophy: number; endurance: number };
  topSets?: {
    exerciseId: string;
    name: string;
    nameAr: string | null;
    weightKg: number;
    reps: number;
    e1rm: number;
  }[];
};

/** Called only after server acceptance, before clearing the matching durable draft. */
export function workoutCompletion(workout: Workout): WorkoutCompletion | undefined {
  if (!workout.session || workout.phase !== "finishing" || !workout.finishedAt) return;
  const start = Date.parse(workout.session.started_at),
    end = Date.parse(workout.finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return;
  return completionFromSets(
    {
      id: workout.session.id,
      title: workout.session.title,
      startedAt: workout.session.started_at,
      finishedAt: workout.finishedAt,
    },
    workout.sets
      .filter((set) => set.sync !== "deleted")
      .map((set) => ({ ...set, slot: set.slot_key ?? "" })),
    workout.exercises,
  );
}

type CompletionSet = {
  exercise_id: string;
  created_at: string;
  reps: number | null;
  weight_kg: number | null;
  set_role?: string | null | undefined;
  side?: string | null | undefined;
  logging_mode?: string | null | undefined;
  duration_seconds?: number | null | undefined;
  load_convention?: string | null | undefined;
  /** Distinguishes repeated slots of the same exercise. */
  slot: string;
};

/** The same summary from stored sets, used by the debrief and by workout history. */
export function completionFromSets(
  session: Pick<WorkoutCompletion, "id" | "title" | "startedAt" | "finishedAt">,
  sets: CompletionSet[],
  exercises: Exercise[],
): WorkoutCompletion {
  const start = Date.parse(session.startedAt),
    end = Date.parse(session.finishedAt);
  const performance = sets.map((set) => ({
    exercise_id: set.exercise_id,
    created_at: set.created_at,
    reps: set.reps,
    weight_kg: set.weight_kg,
    set_role: (set.set_role ?? "working") as SetDetails["set_role"],
    side: (set.side ?? "bilateral") as SetDetails["side"],
    logging_mode: (set.logging_mode ?? "weighted_reps") as SetDetails["logging_mode"],
    duration_seconds: set.duration_seconds ?? null,
    load_convention: (set.load_convention ?? "external_total") as SetDetails["load_convention"],
  }));
  const totals = performance.reduce(
    (sum, set) => {
      const metric = setMetrics(set);
      return { kg: sum.kg + metric.kg, seconds: sum.seconds + metric.seconds };
    },
    { kg: 0, seconds: 0 },
  );
  const { groups } = muscleVolume(performance, exercises);
  const repRanges = { strength: 0, hypertrophy: 0, endurance: 0 };
  for (const set of performance)
    if (set.set_role === "working" && set.logging_mode !== "timed" && (set.reps ?? 0) > 0)
      repRanges[set.reps! <= 5 ? "strength" : set.reps! <= 12 ? "hypertrophy" : "endurance"]++;
  // Records compare one load convention only, matching Progress.
  const best = personalRecords(
    performance.filter((set) => set.load_convention === "external_total"),
  );
  return {
    ...session,
    durationSeconds: Math.max(0, Math.floor((end - start) / 1000)) || 0,
    exercises: new Set(sets.map((set) => `${set.exercise_id}:${set.slot}`)).size,
    loggedSets: sets.length,
    workingSets: workingCount(sets),
    volumeKg: totals.kg,
    holdSeconds: totals.seconds,
    muscles: MUSCLES.filter((muscle) => groups[muscle].sets > 0)
      .map((muscle) => ({ muscle, sets: groups[muscle].sets }))
      .sort((a, b) => b.sets - a.sets),
    repRanges,
    topSets: [...best].map(([exerciseId, record]) => {
      const exercise = exercises.find((item) => item.id === exerciseId);
      return {
        exerciseId,
        name: exercise?.name_en ?? "",
        nameAr: exercise?.name_ar ?? null,
        weightKg: record.bestWeight,
        reps: record.bestReps,
        e1rm: record.best1rm,
      };
    }),
  };
}
