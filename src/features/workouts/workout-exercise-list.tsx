import { useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { TrainingSuggestion } from "@/features/programs/training-suggestion";
import type { useTrainingFeatures } from "@/hooks/use-training-features";
import type { useSlotRest } from "@/hooks/use-workout-references";
import { formatDuration } from "@/lib/duration";
import type { ExerciseGuidance } from "@/features/exercises/exercise-guidance";
import { useI18n } from "@/lib/i18n";
import { trainingLabel } from "@/features/programs/training-labels";
import { displayWeight, formatMeasure, weightUnit, type Units } from "@/lib/units";
import {
  pairSuperset,
  slotDraftKey,
  slotReference,
  supersetChoices,
  supersetPair,
  workingCount,
  workoutSlots,
} from "@/features/workouts/workout-editor";
import type { WorkoutSet } from "@/features/workouts/workout-store";
import { PlannedSetRows } from "./planned-set-rows";
import type { WorkoutSessionController } from "./types";
import type { useWorkoutActions } from "./use-workout-actions";
import type { useWorkoutEditor } from "./use-workout-editor";
import { WorkoutExerciseCard } from "./workout-exercise-card";
import { WorkoutExerciseOptions } from "./workout-exercise-options";
import { DraftFields } from "./workout-set-editor";
import { HoldTimer } from "./workout-timers";

/** The session's exercise cards; the active card carries logging, options and history. */
export function WorkoutExerciseList({
  controller,
  editor,
  actions,
  units,
  features,
  restPreference,
  slots,
  sets,
  locked,
  name,
  onDetail,
  onSwap,
  onEdit,
}: {
  controller: WorkoutSessionController;
  editor: ReturnType<typeof useWorkoutEditor>;
  actions: ReturnType<typeof useWorkoutActions>;
  units: Units;
  features: ReturnType<typeof useTrainingFeatures>["data"];
  restPreference: ReturnType<typeof useSlotRest>;
  slots: ReturnType<typeof workoutSlots>;
  sets: WorkoutSet[];
  locked: boolean;
  name: (id: string, slot?: string) => string;
  onDetail: (detail: { exercise: ExerciseGuidance; play: boolean }) => void;
  onSwap: () => void;
  onEdit: (set: WorkoutSet) => void;
}) {
  const { workout: w, change, retry, online } = controller;
  const { locale, t, l } = useI18n();
  const wu = weightUnit(units);
  const { busy, error, run, remove, completePlannedSet } = actions;
  const {
    selection,
    exerciseId,
    activePlan,
    selected,
    timed,
    previous,
    draft,
    plannedInitial,
    updateDraft,
    pick,
    logging,
  } = editor;
  const { role, side } = logging;
  const [tools, setTools] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const advancedEntry = useRef<HTMLDivElement>(null);
  const focusAdvancedEntry = useRef(false);
  const restSeconds = restPreference.seconds;
  const prior = previous.data;
  const lastSet =
    prior &&
    `${prior.duration_seconds != null ? formatDuration(prior.duration_seconds) : prior.reps} × ${
      prior.weight_kg == null ? "—" : formatMeasure(displayWeight(prior.weight_kg, units))
    } ${wu}`;
  const currentRows = sets.filter(
    (s) => s.exercise_id === exerciseId && (s.slot_key ?? "") === selection,
  );
  const group = supersetPair(w),
    reference = slotReference(exerciseId, selection);
  const groupIndex = group.indexOf(reference);
  const partnerOptions = useMemo(
    () =>
      tools
        ? supersetChoices({ plan: w.plan, sets: w.sets, exercises: w.exercises }, reference, locale)
        : [],
    [tools, w.plan, w.sets, w.exercises, reference, locale],
  );

  return (
    <div className="space-y-3">
      {slots
        .filter((p) => p.id)
        .map((slot) => {
          const rows = sets.filter(
            (s) => s.exercise_id === slot.id && (s.slot_key ?? "") === slot.key,
          );
          const active = slot.key === selection && slot.id === exerciseId;
          const count = workingCount(rows);
          const catalogue = w.exercises.find((e) => e.id === slot.id);
          const cardExercise = (slot.exercise ? { ...catalogue, ...slot.exercise } : catalogue) as
            ExerciseGuidance | undefined;
          const firstPlanned = activePlan?.sets
            ? w.editor?.plannedRows?.[slotDraftKey(slot.id, slot.key)]?.[0]
            : undefined;
          return (
            <WorkoutExerciseCard
              key={`${slot.key}:${slot.id}`}
              slot={slot}
              cardExercise={cardExercise}
              name={name(slot.id, slot.key)}
              rows={rows}
              active={active}
              locked={locked}
              busy={busy}
              units={units}
              guidance={features?.guidance === true}
              supersetPosition={group.indexOf(slotReference(slot.id, slot.key))}
              onSelect={() => pick(slot.id, slot.key)}
              onOptions={() => setTools(true)}
              onOpenMedia={() => {
                if (cardExercise) onDetail({ exercise: cardExercise, play: true });
              }}
              onEdit={onEdit}
              onDelete={remove}
              actions={
                active && !locked ? (
                  <>
                    {" "}
                    {features?.progression && selection && (
                      <TrainingSuggestion
                        userId={w.userId}
                        slot={selection}
                        exerciseId={exerciseId}
                        onUse={(kg, reps, seconds) =>
                          updateDraft({
                            weight: kg == null ? "" : String(displayWeight(kg, units)),
                            reps: String(seconds ?? reps ?? ""),
                            rpe: "",
                          })
                        }
                      />
                    )}
                    <Sheet
                      open={tools}
                      onOpenChange={(open) => {
                        if (!busy) setTools(open);
                      }}
                    >
                      <SheetContent
                        side="bottom"
                        className="max-h-[85dvh] overflow-y-auto rounded-t-2xl p-5"
                        onCloseAutoFocus={(event) => {
                          if (!focusAdvancedEntry.current) return;
                          event.preventDefault();
                          focusAdvancedEntry.current = false;
                          advancedEntry.current?.scrollIntoView({ block: "center" });
                          advancedEntry.current
                            ?.querySelector("input")
                            ?.focus({ preventScroll: true });
                        }}
                      >
                        <div className="mx-auto max-w-lg space-y-4">
                          <SheetTitle>{l("Exercise options", "خيارات التمرين")}</SheetTitle>
                          <SheetDescription>{name(exerciseId, selection)}</SheetDescription>
                          {tools && (
                            <WorkoutExerciseOptions
                              actions={
                                <>
                                  {" "}
                                  <Button
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => void retry()}
                                  >
                                    {l("Retry sync", "إعادة المزامنة")}
                                  </Button>
                                  {features?.guidance && (
                                    <Button
                                      variant="outline"
                                      disabled={busy}
                                      onClick={() => {
                                        setTools(false);
                                        if (selected)
                                          onDetail({
                                            exercise: selected as ExerciseGuidance,
                                            play: false,
                                          });
                                      }}
                                    >
                                      {l("Instructions", "طريقة الأداء")}
                                    </Button>
                                  )}
                                  <Button
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => {
                                      setTools(false);
                                      onSwap();
                                    }}
                                  >
                                    {l("Swap exercise", "استبدال التمرين")}
                                  </Button>
                                </>
                              }
                              onClose={() => setTools(false)}
                              timed={timed}
                              disabled={busy}
                              error={error || w.error || ""}
                              rest={{
                                seconds: restSeconds,
                                ready: restPreference.ready,
                                error: restPreference.error,
                                onSave: (seconds) => run(() => restPreference.save(seconds), true),
                              }}
                              onEditSet={async (seconds) => {
                                await run(async () => {
                                  await editor.persistDraft();
                                  if (
                                    seconds != null &&
                                    (seconds !== restSeconds || restPreference.error)
                                  )
                                    await restPreference.save(seconds);
                                  focusAdvancedEntry.current = true;
                                  setAdvanced(true);
                                  setTools(false);
                                }, true);
                              }}
                              onDraft={updateDraft}
                              equipment={selected?.equipment}
                              units={units}
                              draft={draft}
                              onWarmup={editor.loadWarmup}
                              logging={{
                                ...logging,
                                enabled: features?.logging === true,
                                rows: currentRows,
                              }}
                              superset={{
                                value:
                                  groupIndex >= 0 ? (group[groupIndex === 0 ? 1 : 0] ?? "") : "",
                                options: partnerOptions,
                                onChange: (ref) => {
                                  void run(() => change((c) => pairSuperset(c, reference, ref)));
                                },
                              }}
                            />
                          )}
                        </div>
                      </SheetContent>
                    </Sheet>
                  </>
                ) : undefined
              }
              primaryAction={
                active && !locked && firstPlanned ? (
                  <Button
                    type="submit"
                    form={`planned-${firstPlanned.id}`}
                    className="h-12 w-full"
                    disabled={busy || !restPreference.ready || !!w.holdStartedAt}
                  >
                    <Check aria-hidden className="size-4" />
                    {l(`Log set ${firstPlanned.number}`, `تسجيل المجموعة ${firstPlanned.number}`)}
                  </Button>
                ) : undefined
              }
              history={
                active ? (
                  previous.data ? (
                    <p className="rounded-xl bg-row p-4 text-sm">
                      <bdi dir="ltr">{lastSet}</bdi>
                      <span className="mt-2 block text-xs text-muted-foreground">
                        {new Date(previous.data.created_at).toLocaleDateString(
                          l("en-GB", "ar-EG-u-nu-latn"),
                        )}
                        {previous.data.workout_sessions?.origin === "import"
                          ? l(" · Imported", " · مستورد")
                          : ""}
                        {previous.data.cached ? l(" · Cached on device", " · نسخة على الجهاز") : ""}
                      </span>
                    </p>
                  ) : (
                    <p role="status" className="text-sm text-muted-foreground">
                      {previous.isPending
                        ? l("Loading previous performance…", "جارٍ تحميل الأداء السابق…")
                        : l(
                            "No earlier sets for this exercise yet. Log your first one.",
                            "لسه مفيش مجموعات سابقة للتمرين ده. سجّل أول واحدة.",
                          )}
                    </p>
                  )
                ) : undefined
              }
            >
              {active && !locked && (
                <>
                  {!!activePlan?.sets && (
                    <>
                      {previous.data && (
                        <p className="text-xs text-muted-foreground">
                          {l("Last completed set", "آخر مجموعة مكتملة")}: {lastSet} ·{" "}
                          {new Date(previous.data.created_at).toLocaleDateString(
                            l("en-GB", "ar-EG-u-nu-latn"),
                          )}
                          {previous.data.cached
                            ? l(" · Cached on device", " · نسخة على الجهاز")
                            : ""}
                          {previous.data.workout_sessions.origin === "import"
                            ? l(" · Imported", " · مستورد")
                            : ""}
                        </p>
                      )}
                      {!online && !previous.isPending && !previous.data && (
                        <p className="text-xs text-muted-foreground">
                          {l(
                            "Go online to see last time's numbers for this slot.",
                            "اتصل بالإنترنت لعرض أرقام المرة السابقة لهذه الخانة.",
                          )}
                        </p>
                      )}
                      <PlannedSetRows
                        controller={controller}
                        exercise={exerciseId}
                        slot={selection}
                        units={units}
                        timed={timed}
                        initial={plannedInitial}
                        previous={previous.data?.sets}
                        ready={!previous.isPending || !online}
                        disabled={busy || !restPreference.ready}
                        onComplete={(id, value) =>
                          completePlannedSet({
                            id,
                            value,
                            exerciseId,
                            selection,
                            units,
                            restSeconds,
                            onNext: pick,
                          })
                        }
                      />
                      <Button
                        variant="ghost"
                        aria-expanded={advanced}
                        onClick={() => setAdvanced(!advanced)}
                      >
                        {l("Additional / advanced set", "مجموعة إضافية / متقدمة")}
                      </Button>
                    </>
                  )}
                  {(!activePlan?.sets || advanced) && (
                    <div
                      ref={advancedEntry}
                      data-advanced-set-entry
                      className="rounded-xl bg-background/50 p-3"
                    >
                      <p className="mb-3 text-sm font-semibold">
                        {l("Next set", "المجموعة التالية")} {Math.floor(count) + 1}
                        {role !== "working" ? ` · ${trainingLabel(role, locale)}` : ""}
                        {side !== "bilateral" ? ` · ${trainingLabel(side, locale)}` : ""}
                      </p>
                      <DraftFields
                        draft={draft}
                        onChange={updateDraft}
                        timed={timed}
                        units={units}
                        ghost={editor.ghost}
                      />
                      {previous.data && (
                        <button
                          className="mt-3 min-h-11 text-start text-xs text-gold"
                          onClick={editor.copyPrevious}
                        >
                          {l("Use previous", "استخدام السابق")}: {lastSet} ·{" "}
                          {new Date(previous.data.created_at).toLocaleDateString(
                            l("en-GB", "ar-EG-u-nu-latn"),
                          )}
                          {previous.data.workout_sessions?.origin === "import"
                            ? l(" · Imported", " · مستورد")
                            : ""}
                          {previous.data.cached
                            ? l(" · Cached on device", " · نسخة على الجهاز")
                            : ""}
                          {selection && previous.data.match === "exercise"
                            ? l(" · Other compatible session", " · جلسة أخرى متوافقة")
                            : ""}
                        </button>
                      )}
                      {previous.isError && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          {l(
                            "Couldn't load last time's numbers. You can still log a set.",
                            "تعذر تحميل أرقام المرة السابقة. يمكنك تسجيل المجموعة.",
                          )}
                        </p>
                      )}
                      {!online && !previous.isPending && !previous.data && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          {l(
                            "Go online to see last time's numbers for this exercise.",
                            "اتصل بالإنترنت لعرض أرقام المرة السابقة لهذا التمرين.",
                          )}
                        </p>
                      )}
                      {timed && !w.editor?.holdRow && (
                        <HoldTimer
                          started={w.holdStartedAt ?? null}
                          onToggle={() =>
                            void run(async () => {
                              const started = w.holdStartedAt;
                              await change((c) => ({
                                ...c,
                                holdStartedAt: started ? null : Date.now(),
                              }));
                              if (started)
                                updateDraft({
                                  reps: String(
                                    Math.max(1, Math.floor((Date.now() - started) / 1000)),
                                  ),
                                });
                            })
                          }
                        />
                      )}
                      {side === "right" && (
                        <Button variant="ghost" onClick={editor.copyLeft}>
                          {l("Same as left", "مثل الجانب الأيسر")}
                        </Button>
                      )}
                      <Button
                        className="mt-3 w-full"
                        disabled={busy || !restPreference.ready}
                        onClick={() => void editor.logSet(restSeconds)}
                      >
                        <Check />
                        {t("logSet")}
                      </Button>
                    </div>
                  )}
                  {!activePlan?.sets && slot.sets > count + 1 && (
                    <p className="text-xs text-muted-foreground">
                      {Math.ceil(slot.sets - count - 1)}{" "}
                      {l(
                        "further planned sets · not yet completed",
                        "مجموعات مخططة أخرى · غير مكتملة",
                      )}
                    </p>
                  )}
                </>
              )}
            </WorkoutExerciseCard>
          );
        })}
    </div>
  );
}
