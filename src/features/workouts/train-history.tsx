import { getRouteApi } from "@tanstack/react-router";
import { qk } from "@/lib/query-keys";
import { useUnits } from "@/hooks/use-units";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { History, Pencil } from "lucide-react";
import {
  loadWorkoutHistoryPage,
  loadWorkoutHistorySummary,
} from "@/features/workouts/workout-history-data";
import { OfflineHistoryUnavailableError } from "@/features/workouts/workout-history-cache";
import { Button } from "@/components/ui/button";
import { RenameWorkoutSheet } from "@/features/workouts/rename-workout-sheet";
import { renameWorkout } from "@/features/workouts/workout-title";
import { useI18n } from "@/lib/i18n";
import { useWorkout } from "@/hooks/use-workout";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { WorkoutHistoryDetail } from "@/features/workouts/workout-history-detail";
import { type ExerciseGuidance } from "@/features/exercises/exercise-guidance";
import { WorkoutHistoryFilters } from "@/features/workouts/workout-history-filters";
import { activityDay } from "@/lib/dates";

const routeApi = getRouteApi("/_authenticated/_shell/train");

/** The History tab: filtered, paged workout history with rename and repeat. */
export function TrainHistory({
  w,
  ready,
  repeating,
  repeat,
}: {
  w: ReturnType<typeof useWorkout>["workout"];
  ready: boolean;
  repeating: boolean;
  repeat: (s: { id: string; title: string | null }) => void;
}) {
  const { user } = routeApi.useRouteContext();
  const search = routeApi.useSearch(),
    navigate = routeApi.useNavigate();
  const units = useUnits(user.id);
  const { t, l } = useI18n();
  const { data: features } = useTrainingFeatures(user.id);
  const queryClient = useQueryClient();
  const historyPage = search.page ?? 0,
    expandedHistory = search.session;
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const validRange = !search.from || !search.to || search.from <= search.to;
  const {
    data: historyResult,
    isPending: historyPending,
    error: historyError,
    refetch: retryHistory,
  } = useQuery({
    enabled: ready && (!w.session || search.view === "overview") && validRange,
    queryKey: qk.sessionPage(user.id, historyPage, search.q, search.from, search.to),
    networkMode: "always",
    queryFn: ({ signal }) => loadWorkoutHistoryPage(user.id, search, signal),
  });
  const history = historyResult?.rows;
  const linkedOutsidePage =
    !!expandedHistory && !!history && !history.some((s) => s.id === expandedHistory);
  const linked = useQuery({
    queryKey: qk.linkedWorkout(user.id, expandedHistory),
    enabled:
      (!w.session || search.view === "overview") &&
      linkedOutsidePage &&
      !historyError &&
      validRange,
    retry: 0,
    networkMode: "always",
    queryFn: ({ signal }) => loadWorkoutHistorySummary(user.id, expandedHistory!, signal),
  });
  const displayedHistory =
    linkedOutsidePage && linked.data ? [linked.data, ...(history ?? [])] : history;
  return (
    <>
      <h2 className="sr-only">{t("history")}</h2>
      {historyResult?.source === "device" && (
        <p role="status" className="my-3 text-sm text-muted-foreground">
          {l(
            `Showing downloaded workout history. Latest refreshed dates: ${historyResult.from} to ${historyResult.to}. Connect to see other history.`,
            `عرض سجل التمارين المنزّل. آخر نطاق تم تحديثه: ${historyResult.from} إلى ${historyResult.to}. اتصل لعرض بقية السجل.`,
          )}
        </p>
      )}
      {historyResult?.source === "device" && (
        <p className="text-xs text-muted-foreground">
          {l("Downloaded date ranges", "نطاقات التواريخ المنزّلة")}:{" "}
          {historyResult.coverage.map((range, index) => (
            <span key={`${range.from}:${range.to}`}>
              {index > 0 ? " · " : ""}
              <bdi dir="ltr">
                {range.from} – {range.to}
              </bdi>
            </span>
          ))}
        </p>
      )}
      <WorkoutHistoryFilters
        key={`${search.q ?? ""}:${search.from ?? ""}:${search.to ?? ""}`}
        search={search}
        onApply={(filters) =>
          void navigate({ search: { section: "history", view: search.view, ...filters } })
        }
      />
      {historyResult?.hasIncompleteDateCoverage && (
        <p role="status" className="my-3 text-sm text-pending">
          {l(
            "Some selected dates have not been downloaded. Results show saved workouts only.",
            "لم يتم تنزيل بعض التواريخ المحددة. تعرض النتائج التمارين المحفوظة فقط.",
          )}
        </p>
      )}
      {linkedOutsidePage && linked.isFetching && (
        <p role="status">{l("Opening linked workout…", "جارٍ فتح الجلسة المرتبطة…")}</p>
      )}
      {linkedOutsidePage && !linked.isPending && !linked.data && (
        <p role="alert">
          {linked.error instanceof OfflineHistoryUnavailableError
            ? l(
                "This workout has not been downloaded. Connect to open it.",
                "لم يتم تنزيل هذه الجلسة. اتصل لفتحها.",
              )
            : linked.error
              ? l("Could not open linked workout.", "تعذر فتح الجلسة المرتبطة.")
              : l(
                  "You can't open this workout from your account.",
                  "لا يمكنك فتح هذه الجلسة من حسابك.",
                )}
          {linked.error && (
            <Button variant="outline" onClick={() => void linked.refetch()}>
              {l("Retry linked workout", "إعادة المحاولة")}
            </Button>
          )}
        </p>
      )}
      <RenameWorkoutSheet
        open={!!renaming}
        onOpenChange={(open) => !open && setRenaming(null)}
        initial={renaming?.title ?? ""}
        onSave={async (title) => {
          if (!navigator.onLine)
            throw new Error(
              l(
                "Connect to the internet to rename this workout.",
                "اتصل بالإنترنت لإعادة تسمية التمرين.",
              ),
            );
          // Server errors are technical; members see one plain message.
          await renameWorkout(user.id, renaming!.id, title).catch(() => {
            throw new Error(
              l("Could not save the name. Try again.", "تعذر حفظ الاسم. حاول مرة أخرى."),
            );
          });
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: qk.sessions(user.id) }),
            queryClient.invalidateQueries({ queryKey: qk.linkedWorkout(user.id) }),
          ]);
          toast.success(l("Workout renamed", "تمت إعادة التسمية"));
        }}
      />
      <ul className="mt-4 space-y-3" data-stitch-history>
        {historyPending && validRange && (
          <li role="status" className="p-4">
            {l("Loading workouts...", "جارٍ تحميل الجلسات…")}
          </li>
        )}
        {historyError && (
          <li role="alert" className="p-4">
            {historyError instanceof OfflineHistoryUnavailableError
              ? l(
                  "Workout history has not been downloaded for this account. Connect and use Download for offline use in Profile.",
                  "لم يتم تنزيل سجل التمارين لهذا الحساب. اتصل واستخدم التنزيل دون اتصال في الملف الشخصي.",
                )
              : l("Could not load history.", "تعذر تحميل السجل.")}{" "}
            <Button variant="outline" onClick={() => void retryHistory()}>
              {l("Retry", "إعادة المحاولة")}
            </Button>
          </li>
        )}
        {!historyPending && !historyError && !history?.length && (
          <li className="p-6 text-sm text-muted-foreground">
            {search.q || search.from || search.to
              ? historyResult?.source === "device"
                ? l(
                    "No downloaded workouts match these filters.",
                    "لا توجد تمارين منزّلة تطابق هذه الفلاتر.",
                  )
                : l("No workouts match these filters.", "لا توجد جلسات مطابقة لهذه الفلاتر.")
              : historyResult?.source === "device"
                ? l("No workouts in downloaded history.", "لا توجد تمارين في السجل المنزّل.")
                : t("noWorkouts")}
          </li>
        )}
        {validRange &&
          displayedHistory?.map((s) => (
            <li
              key={s.id}
              className={`rounded-xl border bg-card p-4 text-sm ${expandedHistory === s.id ? "border-gold" : "border-border"}`}
            >
              <div className="flex flex-col items-stretch gap-3">
                <button
                  type="button"
                  className="min-h-11 min-w-0 w-full text-start font-semibold break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                  aria-expanded={expandedHistory === s.id}
                  aria-controls={`history-${s.id}`}
                  aria-label={`${l("View workout details", "عرض تفاصيل الجلسة")}: ${s.title ?? t("workout")}`}
                  onClick={() =>
                    void navigate({
                      search: {
                        ...search,
                        session: expandedHistory === s.id ? undefined : s.id,
                      },
                    })
                  }
                >
                  <span className="block text-xs font-normal text-muted-foreground">
                    {new Date(
                      `${s.activity_date ?? activityDay(s.started_at)}T12:00:00Z`,
                    ).toLocaleDateString(l("en-GB", "ar-EG-u-nu-latn"), {
                      timeZone: "UTC",
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                    {s.time_precision !== "date" &&
                      s.finished_at &&
                      Date.parse(s.finished_at) >= Date.parse(s.started_at) &&
                      ` · ${Math.round((Date.parse(s.finished_at) - Date.parse(s.started_at)) / 60000)} ${l("min", "د")}`}
                  </span>
                  <span className="mt-2 block font-heading text-lg font-bold leading-6">
                    {s.title ?? t("workout")}
                  </span>
                  {linkedOutsidePage && s.id === expandedHistory && (
                    <span className="block text-xs text-muted-foreground">
                      {l(
                        "Linked workout outside this page's results",
                        "جلسة مرتبطة خارج نتائج هذه الصفحة",
                      )}
                    </span>
                  )}
                  <span className="mt-2 block text-xs font-normal text-muted-foreground">
                    {expandedHistory === s.id
                      ? l("Hide details", "إخفاء التفاصيل")
                      : l("View details", "عرض التفاصيل")}
                  </span>
                </button>
                <span className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {s.set_logs[0]?.count ?? 0}{" "}
                    {s.set_logs[0]?.count === 1 ? l("set", "مجموعة") : t("sets")}{" "}
                    {s.origin === "import" ? l("· Imported", "· مستورد") : ""}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ms-auto"
                    aria-label={`${l("Rename workout", "إعادة تسمية التمرين")}: ${s.title ?? t("workout")}`}
                    onClick={() => setRenaming({ id: s.id, title: s.title ?? t("workout") })}
                  >
                    <Pencil aria-hidden />
                    {l("Rename", "تسمية")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!w.session || !ready || repeating}
                    onClick={() => repeat(s)}
                  >
                    {l("Repeat workout", "تكرار الجلسة")}
                  </Button>
                </span>
              </div>
              <div id={`history-${s.id}`}>
                {expandedHistory === s.id && (
                  <WorkoutHistoryDetail
                    memberId={user.id}
                    sessionId={s.id}
                    session={s}
                    exercises={w.exercises as ExerciseGuidance[]}
                    guidanceEnabled={features?.guidance === true}
                    units={units}
                  />
                )}
              </div>
            </li>
          ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button
          variant="ghost"
          disabled={!historyPage}
          onClick={() =>
            void navigate({
              search: {
                ...search,
                page: historyPage > 1 ? historyPage - 1 : undefined,
                session: undefined,
              },
            })
          }
        >
          {l("Newer workouts", "جلسات أحدث")}
        </Button>
        <Button
          variant="ghost"
          disabled={!validRange || historyPending || !!historyError || (history?.length ?? 0) < 20}
          onClick={() =>
            void navigate({ search: { ...search, page: historyPage + 1, session: undefined } })
          }
        >
          {l("Older workouts", "جلسات أقدم")}
        </Button>
      </div>
    </>
  );
}
