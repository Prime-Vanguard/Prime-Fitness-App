import { qk } from "@/lib/query-keys";
import { displayName } from "@/features/exercises/exercise-name";
import { useUnits } from "@/hooks/use-units";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dumbbell, Activity, ChevronRight, History } from "lucide-react";
import {
  loadWorkoutHistoryPage,
  loadWorkoutHistoryDetails,
} from "@/features/workouts/workout-history-data";
import { PageHeader } from "@/components/page-header";
import { MemberSections } from "@/components/member-sections";
import { LegacyWorkoutRecovery } from "@/features/offline/legacy-workout-recovery";
import { Button } from "@/components/ui/button";
import { ForgeBand } from "@/components/forge-band";
import { useI18n } from "@/lib/i18n";
import { numberLocale } from "@/lib/number-locale";
import { useWorkout } from "@/hooks/use-workout";
import { MyProgram } from "@/features/programs/my-program";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { CardioPanel } from "@/features/cardio/cardio-panel";
import { TrainingSchedule } from "@/features/programs/training-schedule";
import { WorkoutSession } from "@/features/workouts/workout-session";
import { WorkoutComplete } from "@/features/workouts/workout-complete";
import {
  exerciseWithSnapshot,
  type ExerciseGuidance,
} from "@/features/exercises/exercise-guidance";
import { trainingSearch } from "@/features/programs/training-search";
import { loadSessionExercises } from "@/features/workouts/workout-history-data";
import { TrainHistory } from "@/features/workouts/train-history";

export const Route = createFileRoute("/_authenticated/_shell/train")({
  component: Train,
  validateSearch: trainingSearch,
  head: () => ({ meta: [{ title: "Train — Prime Fitness" }] }),
});

function Train() {
  const { user } = Route.useRouteContext();
  const controller = useWorkout(user.id);
  const units = useUnits(user.id);
  const { t, locale, l } = useI18n();
  const { workout: w, ready, error } = controller;
  const { data: features } = useTrainingFeatures(user.id);
  const queryClient = useQueryClient();
  // One repeat at a time: a second tap while history loads would start a second session.
  const [repeating, setRepeating] = useState(false);
  const search = Route.useSearch(),
    navigate = Route.useNavigate();
  const section = search.section ?? "workout";
  // Shares the unfiltered first history page cache; a failed read just hides the card.
  const recent = useQuery({
    enabled: ready && section === "workout" && !w.session,
    queryKey: qk.sessionPage(user.id, 0),
    networkMode: "always",
    queryFn: ({ signal }) => loadWorkoutHistoryPage(user.id, {}, signal),
  }).data?.rows.slice(0, 3);
  const recentIds = (recent ?? []).map((s) => s.id);
  // Exercise names for the recent cards; a failed or offline read only hides the names.
  const recentExercises = useQuery({
    enabled: recentIds.length > 0 && section === "workout" && ready && !w.session,
    queryKey: ["recent-exercises", user.id, recentIds.join()],
    retry: 0,
    queryFn: () => loadSessionExercises(user.id, recentIds),
  }).data;
  const exerciseNames = (sessionId: string) =>
    (recentExercises ?? [])
      .filter((row) => row.session_id === sessionId)
      .map((row) => {
        const snap = row.snapshot as { name_en?: string; name_ar?: string | null } | null;
        return displayName((locale === "ar" && snap?.name_ar) || snap?.name_en) || "";
      })
      .filter((name, i, all) => !!name && all.indexOf(name) === i);
  // Starts a free session with a past workout's exercises and working-set counts.
  const repeat = (s: { id: string; title: string | null }) => {
    setRepeating(true);
    void repeatSession(s)
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setRepeating(false));
  };
  const repeatSession = async (s: { id: string; title: string | null }) => {
    const { slots, sets } = await loadWorkoutHistoryDetails(
      user.id,
      s.id,
      AbortSignal.timeout(15000),
    );
    const snapshotExercises = slots.map((slot) =>
      exerciseWithSnapshot(
        slot.exercise_id,
        slot.snapshot,
        (w.exercises as ExerciseGuidance[]).find((exercise) => exercise.id === slot.exercise_id),
      ),
    );
    if (!snapshotExercises.length)
      throw new Error(l("This workout has no exercises to repeat.", "لا توجد تمارين لتكرارها."));
    await controller.start(
      // A generic source keeps the generic title so the session header names the muscles.
      !s.title || ["Workout", "تمرين"].includes(s.title)
        ? t("workout")
        : `${s.title} · ${l("Repeat", "تكرار")}`,
      slots.map((slot, i) => ({
        id: slot.exercise_id,
        sets: Math.max(
          1,
          sets.filter((row) => row.workout_exercise_id === slot.id && row.set_role === "working")
            .length,
        ),
        reps: String(
          sets.find((row) => row.workout_exercise_id === slot.id)?.duration_seconds ??
            sets.find((row) => row.workout_exercise_id === slot.id)?.reps ??
            "",
        ),
        exercise: snapshotExercises[i]!,
      })),
      snapshotExercises,
    );
  };
  // Today’s Start button: start a free session once the library is ready, then drop the flag.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (search.start !== "free" || !ready || autoStarted.current) return;
    if (!w.session && !w.exercises.length) return;
    autoStarted.current = true;
    void navigate({ search: { ...search, start: undefined }, replace: true });
    if (!w.session) void controller.start(t("workout")).catch((e: Error) => toast.error(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.start, ready, w.session, w.exercises.length]);
  if (ready && w.session && search.view !== "overview")
    return <WorkoutSession key={`${w.session.id}:${units}`} controller={controller} />;
  return (
    <>
      <div className={section === "cardio" ? "relative pe-12" : ""}>
        <PageHeader
          eyebrowTone="accent"
          title={section === "cardio" ? l("Cardio & HIIT", "الكارديو وHIIT") : t("train")}
          eyebrow={section === "cardio" ? l("Intervals & endurance", "الفترات والتحمل") : ""}
        />
        {section === "cardio" && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute end-0 bottom-1"
            aria-label={l("Back to workouts", "العودة إلى التمارين")}
            onClick={() => void navigate({ search: { ...search, section: undefined } })}
          >
            <ChevronRight aria-hidden className="size-5 rotate-180 rtl:rotate-0" />
          </Button>
        )}
      </div>
      {!ready && <p role="status">{l("Opening your workout…", "جارٍ فتح التمرين…")}</p>}
      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-amber-500/40 p-3 text-sm">
          {error}
        </p>
      )}
      {section !== "cardio" && (
        <MemberSections
          animated
          appearance="segmented"
          label={l("Training sections", "أقسام التدريب")}
          value={section}
          items={[
            ["workout", t("workout")],
            ["program", t("myProgram")],
            ["history", t("history")],
          ]}
          onSelect={(value) =>
            void navigate({
              search: { ...search, section: value === "workout" ? undefined : value },
            })
          }
        />
      )}
      <LegacyWorkoutRecovery key={user.id} userId={user.id} />
      {/* Completing a prescribed day returns to Program; keep its accepted receipt visible there too. */}
      {ready &&
        w.userId === user.id &&
        !w.session &&
        (section === "workout" || section === "program") &&
        w.completion && (
          <WorkoutComplete
            receipt={w.completion}
            memberId={user.id}
            units={units}
            onDismiss={() => {
              void controller
                .change((current) => ({ ...current, completion: undefined }))
                .catch((e: Error) => toast.error(e.message));
            }}
          />
        )}
      {section === "cardio" &&
        (features?.cardio ? (
          <CardioPanel userId={user.id} />
        ) : (
          <p role="status" className="mt-5 text-sm text-muted-foreground">
            {l(
              "Cardio availability could not be confirmed. Reconnect or select another training section.",
              "تعذر تأكيد إتاحة الكارديو. اتصل أو اختر قسماً آخر للتدريب.",
            )}
          </p>
        ))}
      {section === "program" && (
        <>
          <MyProgram
            userId={user.id}
            exercises={w.exercises as ExerciseGuidance[]}
            guidanceEnabled={features?.guidance === true}
            canStart={ready && !w.session && !error && !!features && !features.scheduling}
            onStart={controller.start}
          />
        </>
      )}
      {(section === "workout" || section === "program") && (
        <TrainingSchedule
          compact={section === "workout"}
          userId={user.id}
          onStart={controller.start}
          canStart={ready && !w.session && !error}
          exercises={w.exercises as ExerciseGuidance[]}
          guidanceEnabled={features?.guidance === true}
        />
      )}
      {section === "workout" &&
        ready &&
        (w.session ? (
          <section
            className="mt-5 space-y-3 rounded-xl border border-gold/40 bg-card p-4"
            data-workout-resume
          >
            {/* Hub navigation only: the same controller still owns the session and sets. */}
            <h2 className="font-heading text-lg font-semibold">
              {w.session.title || t("workout")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {l(
                "Your workout is still open. Resume logging when ready.",
                "تمرينك ما زال مفتوحاً. تابع التسجيل عندما تكون مستعداً.",
              )}
            </p>
            <Button
              onClick={() =>
                void navigate({ search: { ...search, view: undefined, section: undefined } })
              }
            >
              {t("continueWorkout")}
            </Button>
          </section>
        ) : (
          <ForgeBand className="mt-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-bold">{l("Free session", "جلسة حرة")}</h2>
              <Dumbbell aria-hidden className="size-6 shrink-0 text-gold" />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {l(
                "Add exercises as you go and name it when you like. Sets save on this phone first.",
                "ضيف التمارين وإنت بتتمرن وسمّيه وقت ما تحب. المجموعات بتتحفظ على الموبايل الأول.",
              )}
            </p>
            <Button
              className="mt-4 w-full"
              size="lg"
              disabled={!w.exercises.length}
              onClick={() => {
                // The generic title is replaced in the session header by the muscles trained.
                void controller.start(t("workout")).catch((e: Error) => toast.error(e.message));
              }}
            >
              {t("startWorkout")}
            </Button>
          </ForgeBand>
        ))}
      {section === "workout" && ready && !w.session && recent?.length === 0 && (
        <p className="mt-4 text-sm text-muted-foreground">
          {l(
            "Your last three workouts will show here, ready to repeat in one tap.",
            "آخر 3 تمارين ليك هتظهر هنا، وتقدر تكررها بلمسة واحدة.",
          )}
        </p>
      )}
      {section === "workout" && ready && !w.session && !!recent?.length && (
        <section className="mt-6" aria-labelledby="recent-workouts">
          <h2 id="recent-workouts" className="font-heading text-base font-bold">
            {l("Recent workouts", "آخر التمارين")}
          </h2>
          <ul className="mt-3 space-y-3">
            {recent.map((s) => {
              const sets = s.set_logs?.[0]?.count ?? 0;
              const names = exerciseNames(s.id);
              return (
                <li key={s.id} className="surface-card p-4">
                  <button
                    type="button"
                    onClick={() => void navigate({ search: { section: "history", session: s.id } })}
                    className="flex min-h-11 w-full items-center gap-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                  >
                    <History aria-hidden className="size-5 shrink-0 text-gold" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-heading font-bold">
                        {s.title || t("workout")}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {new Date(s.started_at).toLocaleDateString(numberLocale(locale), {
                          timeZone: "Africa/Cairo",
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                        })}
                        {", "}
                        {l(sets === 1 ? "1 set" : `${sets} sets`, `${sets} مجموعة`)}
                      </span>
                    </span>
                    <ChevronRight
                      aria-hidden
                      className="size-5 shrink-0 text-muted-foreground rtl:rotate-180"
                    />
                  </button>
                  {!!names.length && (
                    <p className="mt-2 text-sm text-muted-foreground">
                      {names.slice(0, 4).join(l(", ", "، "))}
                      {names.length > 4 &&
                        l(` and ${names.length - 4} more`, ` و${names.length - 4} كمان`)}
                    </p>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3"
                    disabled={!ready || !!w.session || repeating}
                    onClick={() => repeat(s)}
                  >
                    {l("Repeat workout", "تكرار الجلسة")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {features?.cardio && section === "workout" && (
        <button
          type="button"
          aria-label={l("Cardio", "الكارديو")}
          onClick={() => void navigate({ search: { section: "cardio", view: search.view } })}
          className="mt-4 flex min-h-20 w-full items-center gap-4 rounded-2xl bg-card p-5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
        >
          <Activity aria-hidden className="size-6 shrink-0 text-gold" />
          <span className="min-w-0 flex-1">
            <span className="block font-heading font-bold">
              {l("Cardio & HIIT workouts", "تمارين الكارديو وHIIT")}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {l("Log cardio or run an interval session", "سجّل الكارديو أو ابدأ جلسة فترات")}
            </span>
          </span>
          <ChevronRight
            aria-hidden
            className="size-5 shrink-0 text-muted-foreground rtl:rotate-180"
          />
        </button>
      )}
      {section === "history" && (
        <TrainHistory w={w} ready={ready} repeating={repeating} repeat={repeat} />
      )}
    </>
  );
}
