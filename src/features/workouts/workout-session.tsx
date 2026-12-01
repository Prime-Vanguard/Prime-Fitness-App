import { holdForWorkout, rememberStartXp } from "@/features/rewards/celebrate";
import { displayName } from "@/features/exercises/exercise-name";
import { useGamification } from "@/hooks/use-gamification";
import { useWorkoutEditor } from "@/features/workouts/use-workout-editor";
import { RenameWorkoutSheet } from "@/features/workouts/rename-workout-sheet";
import { muscleLabel } from "@/features/progress/muscle-volume";
import { useWorkoutActions } from "@/features/workouts/use-workout-actions";
import { useEffect, useRef, useState } from "react";
import { selectExercises } from "@/features/workouts/select-exercises";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, Download, Pencil, Plus } from "lucide-react";
import type { WorkoutSessionController } from "@/features/workouts/types";
import { SetEditor } from "@/features/workouts/workout-set-editor";
import { SessionTime, RestTimer } from "@/features/workouts/workout-timers";
import { WorkoutReview } from "@/features/workouts/workout-review";
import { useWorkoutWakeLock } from "@/features/workouts/use-workout-wake-lock";
import { useUnits } from "@/hooks/use-units";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { useI18n } from "@/lib/i18n";
import { pendingCount, type WorkoutSet } from "@/features/workouts/workout-store";
import {
  editWorkoutSet,
  revisionOf,
  workingCount,
  workoutSlots,
  slotReference,
} from "@/features/workouts/workout-editor";
import { displayWeight, weightUnit, formatMeasure } from "@/lib/units";
import { setMetrics, type PerformanceSet } from "@/features/programs/training-model";
import type { ExerciseGuidance } from "@/features/exercises/exercise-guidance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ExerciseDetail } from "@/features/exercises/exercise-discovery";
import { useSlotRest } from "@/hooks/use-workout-references";
import { BrandLockup } from "@/components/brand-lockup";
import { NotificationBell } from "@/components/notification-bell";
import { WorkoutSyncStatus } from "@/features/workouts/workout-sync-status";
import { ExerciseOverviewSheet } from "@/features/workouts/exercise-overview-sheet";
import { ExerciseLibrarySheet } from "@/features/workouts/exercise-library-sheet";
import { WorkoutExerciseList } from "@/features/workouts/workout-exercise-list";

type Controller = WorkoutSessionController;

export function WorkoutSession({ controller }: { controller: Controller }) {
  const { workout: w, change, online } = controller;
  const { locale, t, l } = useI18n();
  const units = useUnits(w.userId),
    wu = weightUnit(units);
  const { data: features } = useTrainingFeatures(w.userId);
  const actions = useWorkoutActions(controller);
  const { busy, error, setError, run } = actions;
  const editor = useWorkoutEditor({ controller, units, onError: setError, run });
  const { selection, exerciseId, activePlan, pick } = editor;
  const [library, setLibrary] = useState<"add" | "swap" | null>(null);
  const pickerSlots = useRef(new Map<string, string>());
  function openLibrary(mode: "add" | "swap") {
    pickerSlots.current.clear();
    setLibrary(mode);
  }
  async function confirmExercises(ids: string[]) {
    await run(async () => {
      const replacing = library === "swap" && !!activePlan;
      const choices = ids.map((id) => {
        let slot = pickerSlots.current.get(id);
        if (!slot) {
          slot = "local:" + crypto.randomUUID();
          pickerSlots.current.set(id, slot);
        }
        return { id, slot };
      });
      const saved = await change((current) =>
        selectExercises(
          current,
          choices,
          replacing ? { exercise: exerciseId, slot: selection } : undefined,
          locale,
        ),
      );
      pick(saved.editor!.selectedExercise!, saved.editor!.selectedSlot!, false);
      setLibrary(null);
    }, true);
  }
  const [detail, setDetail] = useState<{ exercise: ExerciseGuidance; play: boolean } | null>(null);
  const [review, setReview] = useState(false),
    [discard, setDiscard] = useState(false),
    [overview, setOverview] = useState(false),
    [renaming, setRenaming] = useState(false);
  const [editing, setEditing] = useState<WorkoutSet | null>(null);
  const restPreference = useSlotRest(w.userId, slotReference(exerciseId, selection));
  const restSeconds = restPreference.seconds;
  const sets = w.sets.filter((s) => s.sync !== "deleted");
  const locked = w.phase !== "active";
  const slots = workoutSlots(w);
  if (!slots.some((p) => p.id === exerciseId && p.key === selection))
    slots.push({ id: exerciseId, key: selection, sets: 0, reps: "" });
  const name = (id: string, slot?: string) => {
    const e =
      (slot === undefined
        ? undefined
        : w.plan.find((p) => p.id === id && (p.slot_key ?? "") === slot)?.exercise) ??
      w.exercises.find((e) => e.id === id);
    return displayName((locale === "ar" && e?.name_ar) || e?.name_en) || l("Exercise", "تمرين");
  };
  // Untitled sessions are named by what they train, e.g. "Chest · Triceps".
  const muscleTitle = [
    ...new Set(
      slots
        .map((slot) => w.exercises.find((e) => e.id === slot.id)?.muscle)
        .filter((m): m is string => !!m)
        .map((m) => muscleLabel(m, locale)),
    ),
  ]
    .slice(0, 2)
    .join(" · ");
  // Quick starts are stored with the generic "Workout" title in either language.
  const generic = !w.session!.title || ["Workout", "تمرين"].includes(w.session!.title);
  const title = generic ? muscleTitle || t("workout") : w.session!.title!;
  const current =
    Math.max(
      0,
      slots.findIndex((slot) => slot.id === exerciseId && slot.key === selection),
    ) + 1;
  // When the open exercise reaches its planned sets, open the next unfinished one.
  const doneSets = (slot: (typeof slots)[number]) =>
    workingCount(
      sets.filter((set) => set.exercise_id === slot.id && (set.slot_key ?? "") === slot.key),
    );
  const openSlot = slots[current - 1];
  const openDone = !!openSlot && openSlot.sets > 0 && doneSets(openSlot) >= openSlot.sets;
  const wasDone = useRef({ key: "", done: true });
  useEffect(() => {
    const key = `${selection}:${exerciseId}`;
    const before = wasDone.current;
    wasDone.current = { key, done: openDone };
    if (before.key !== key || before.done || !openDone) return;
    const after = [...slots.slice(current), ...slots.slice(0, current - 1)];
    const next = after.find((slot) =>
      slot.sets > 0 ? doneSets(slot) < slot.sets : doneSets(slot) === 0,
    );
    if (next) pick(next.id, next.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openDone, selection, exerciseId]);
  // Live session totals for the header; same volume rules as the debrief.
  const volumeKg = sets.reduce((sum, set) => sum + setMetrics(set as PerformanceSet).kg, 0);
  const workingSets = workingCount(sets);

  useWorkoutWakeLock();
  // Big celebrations wait until the workout view closes.
  useEffect(() => holdForWorkout(), []);
  // Remember confirmed XP at the start, so the debrief can show what this workout added.
  const startXp = useGamification(w.userId).data?.xp;
  const sessionId = w.session!.id;
  useEffect(() => {
    if (startXp != null) rememberStartXp(sessionId, startXp);
  }, [sessionId, startXp]);

  function exportWorkout() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(w, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `prime-fitness-workout-${w.session!.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="py-0" data-workout-session>
      <div className="flex h-16 items-center justify-between gap-2" data-workout-focus-header>
        {/* Returning to the hub changes presentation only; the controller retains the draft. */}
        <Button asChild variant="ghost" size="icon" className="shrink-0">
          <Link
            to="/train"
            search={{ view: "overview" }}
            aria-label={l("Back to Train", "العودة إلى التدريب")}
            title={l("Back to Train", "العودة إلى التدريب")}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <BrandLockup />
        </div>
        <NotificationBell
          userId={w.userId}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground"
        />
      </div>
      <header className="sticky top-0 z-20 mb-2 grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-2 bg-background py-2">
        <Button asChild variant="ghost" size="icon" className="bg-card text-muted-foreground">
          <Link to="/today" aria-label={l("Minimize", "تصغير")} title={l("Minimize", "تصغير")}>
            <ChevronDown aria-hidden="true" />
          </Link>
        </Button>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1">
            <h1 className="truncate text-base font-bold leading-6" title={title}>
              {title}
            </h1>
            {!locked && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 min-h-8 shrink-0 text-muted-foreground"
                aria-label={l("Rename workout", "إعادة تسمية التمرين")}
                onClick={() => setRenaming(true)}
              >
                <Pencil aria-hidden className="size-4" />
              </Button>
            )}
          </div>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
            <span className="font-display text-sm font-bold tabular-nums text-foreground">
              <SessionTime started={w.session!.started_at} />
            </span>
            <span>
              <bdi className="font-display text-sm font-bold tabular-nums text-foreground">
                {formatMeasure(Math.round(displayWeight(volumeKg, units)))}
              </bdi>{" "}
              {wu}
            </span>
            <span>
              <bdi className="font-display text-sm font-bold tabular-nums text-foreground">
                {formatMeasure(workingSets)}
              </bdi>{" "}
              {workingSets === 1 ? l("set", "مجموعة") : t("sets")}
            </span>
            <button
              className="underline decoration-dotted underline-offset-4 focus-visible:ring-2 focus-visible:ring-gold"
              aria-haspopup="dialog"
              onClick={() => setOverview(true)}
            >
              {l(`Ex ${current} of ${slots.length}`, `التمرين ${current} من ${slots.length}`)}
            </button>
          </p>
        </div>
        {!locked && (
          <Button
            variant={sets.length ? "default" : "outline"}
            size="sm"
            className={sets.length ? "px-4" : "border-transparent bg-card text-muted-foreground"}
            aria-label={t("finishWorkout")}
            disabled={busy || !sets.length}
            onClick={() => setReview(true)}
          >
            {l("Finish", "إنهاء")}
          </Button>
        )}
      </header>
      <div
        className="mb-4 flex gap-1"
        role="img"
        aria-label={l(
          `${slots.length} ${slots.length === 1 ? "exercise" : "exercises"} in this workout`,
          `${slots.length} ${slots.length === 1 ? "تمرين" : "تمارين"} في هذه الجلسة`,
        )}
      >
        {slots.map((slot) => {
          const count = workingCount(
            sets.filter((set) => set.exercise_id === slot.id && (set.slot_key ?? "") === slot.key),
          );
          return (
            <span
              key={`${slot.key}:${slot.id}`}
              className={`h-1 flex-1 rounded-full ${slot.sets > 0 && count >= slot.sets ? "bg-success" : slot.key === selection && slot.id === exerciseId ? "bg-gold" : "bg-raised"}`}
            />
          );
        })}
      </div>
      <WorkoutSyncStatus online={online} pending={pendingCount(w)} error={!!w.error} />
      {(error || w.error) && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/50 p-3 text-sm text-destructive"
        >
          {error || w.error}
        </p>
      )}
      {w.error?.includes("another device") && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            void run(() =>
              change((current) => {
                const id = crypto.randomUUID(),
                  ids = new Map(current.sets.map((s) => [s.id, crypto.randomUUID()]));
                const { occurrence_id: _occurrence, ...session } = current.session!;
                return {
                  ...current,
                  session: { ...session, id, synced: false },
                  phase: "active",
                  finishedAt: null,
                  error: null,
                  sets: current.sets
                    .filter((s) => s.sync !== "deleted")
                    .map((s) => ({
                      ...s,
                      id: ids.get(s.id)!,
                      session_id: id,
                      root_set_id: s.root_set_id ? (ids.get(s.root_set_id) ?? null) : null,
                      sync: "pending",
                    })),
                };
              }),
            )
          }
        >
          {l("Convert draft to standalone workout", "تحويل المسودة إلى جلسة مستقلة")}
        </Button>
      )}
      {locked && (
        <p role="status">
          {l(
            "Workout saved. Waiting for the server to confirm. Rewards update after confirmation.",
            "تم حفظ التمرين. بانتظار تأكيد الخادم وتحديث المكافآت.",
          )}
        </p>
      )}
      <WorkoutExerciseList
        controller={controller}
        editor={editor}
        actions={actions}
        units={units}
        features={features}
        restPreference={restPreference}
        slots={slots}
        sets={sets}
        locked={locked}
        name={name}
        onDetail={setDetail}
        onSwap={() => openLibrary("swap")}
        onEdit={setEditing}
      />
      {!locked && (
        <Button variant="outline" className="mt-4 w-full" onClick={() => openLibrary("add")}>
          <Plus />
          {l("Add exercise", "إضافة تمرين")}
        </Button>
      )}
      <details className="mt-4 rounded-xl border border-border p-4">
        <summary className="min-h-11 cursor-pointer text-sm">
          {l("Session notes & recovery", "ملاحظات الجلسة والاستعادة")}
        </summary>
        <label className="mt-3 block text-sm">
          {t("notes")}
          <Input
            className="mt-2"
            disabled={locked}
            value={w.notes}
            onChange={(e) => {
              const notes = e.target.value;
              void change((c) => ({ ...c, notes })).catch((e: Error) => setError(e.message));
            }}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportWorkout}>
            <Download />
            {l("Export backup", "تصدير نسخة")}
          </Button>
        </div>
      </details>
      {!locked && (
        <div className="mt-2 flex justify-center">
          <Button
            variant="ghost"
            className="min-h-11 text-sm text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
            disabled={busy}
            onClick={() => setDiscard(true)}
          >
            {t("discardWorkout")}
          </Button>
        </div>
      )}
      <RestTimer
        end={w.restEnd}
        seconds={restSeconds}
        locked={locked}
        canStart={sets.length > 0}
        onDuration={(n) => restPreference.save(n)}
        ready={restPreference.ready}
        onChange={(end) =>
          void change((c) => ({ ...c, restEnd: end })).catch((e: Error) => setError(e.message))
        }
      />
      {restPreference.error && (
        <p role="status" className="text-xs text-muted-foreground">
          {l("Using the default rest time for now.", "بنستخدم وقت الراحة الافتراضي دلوقتي.")}
        </p>
      )}
      <ExerciseOverviewSheet
        open={overview}
        onOpenChange={setOverview}
        slots={slots}
        sets={sets}
        current={{ id: exerciseId, key: selection }}
        name={name}
        onPick={pick}
      />
      <ExerciseLibrarySheet
        mode={library}
        onClose={() => {
          if (!busy) setLibrary(null);
        }}
        member={w.userId}
        exercises={w.exercises as ExerciseGuidance[]}
        preferred={w.plan.map((p) => p.id)}
        disabled={busy || locked}
        onConfirm={confirmExercises}
      />
      {detail && (
        <ExerciseDetail
          key={detail.exercise.id}
          exercise={detail.exercise}
          startMedia={detail.play}
          onClose={() => setDetail(null)}
        />
      )}
      <RenameWorkoutSheet
        open={renaming}
        onOpenChange={setRenaming}
        initial={generic ? "" : title}
        onSave={async (next) => {
          await change((c) =>
            c.session ? { ...c, session: { ...c.session, title: next, titleEdited: true } } : c,
          );
        }}
      />
      <WorkoutReview
        startedAt={w.session!.started_at}
        units={units}
        title={title}
        onBackup={exportWorkout}
        open={review || discard}
        discard={discard}
        busy={busy}
        error={error}
        sets={sets}
        slots={slots}
        exerciseName={name}
        onClose={() => {
          setReview(false);
          setDiscard(false);
        }}
        onConfirm={() =>
          void run(async () => {
            await change((c) => ({
              ...c,
              // An unnamed workout keeps the muscle-based name shown in the header.
              session:
                !discard && c.session && generic && muscleTitle
                  ? { ...c.session, title: muscleTitle, titleEdited: true }
                  : c.session,
              phase: discard ? "discarding" : "finishing",
              finishedAt: discard ? null : new Date().toISOString(),
              restEnd: 0,
            }));
            setReview(false);
            setDiscard(false);
          })
        }
      />
      {editing && (
        <SetEditor
          key={editing.id}
          row={editing}
          units={units}
          onClose={() => setEditing(null)}
          onSave={async (value) => {
            await change((c) => editWorkoutSet(c, editing.id, revisionOf(editing), value));
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
