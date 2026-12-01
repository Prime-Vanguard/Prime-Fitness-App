import { qk } from "@/lib/query-keys";
import { displayName } from "@/features/exercises/exercise-name";
import { SelectionIndicator } from "@/components/selection-indicator";
import { NativeSelect } from "@/components/ui/native-select";
import { useUnits } from "@/hooks/use-units";
import { displayWeight, formatMeasure, weightUnit } from "@/lib/units";
import { MemberSections } from "@/components/member-sections";
import { pageSection } from "@/lib/member-sections";
import { useActivityDay } from "@/hooks/use-activity-day";
import { normalizeExercise } from "@/features/exercises/exercise-guidance";
import { addDays, activityDay } from "@/lib/dates";
import { createFileRoute } from "@tanstack/react-router";
import { Activity, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { DeferredProgressChart } from "@/features/progress/deferred-progress-chart";
import { BodyProgress } from "@/features/progress/body-progress";
import { StrengthEvidence } from "@/features/progress/strength-evidence";
import { RecordComparison } from "@/features/progress/record-comparison";
import { ProgressMetrics } from "@/features/progress/progress-metrics";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { trainingLabel } from "@/features/programs/training-labels";
import { MuscleHeatmap } from "@/features/progress/muscle-heatmap";
import { ShareAchievement } from "@/features/rewards/share-achievement";
import { useMe } from "@/hooks/use-me";
import { CardioPanel } from "@/features/cardio/cardio-panel";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { Trophy } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ProgressPhotos } from "@/features/progress/progress-photos";
import { useI18n } from "@/lib/i18n";
import { dailyBest, personalRecords } from "@/features/progress/records";
import { WellnessCheckIn } from "@/features/today/wellness-checkin";
import { ModeRecords } from "@/features/progress/mode-records";
import type { PerformanceSet } from "@/features/programs/training-model";
import { loadProgressOverview, loadStrengthHistory } from "@/features/progress/load-progress";

export const Route = createFileRoute("/_authenticated/_shell/progress")({
  head: () => ({
    meta: [
      { title: "Progress — Prime Fitness" },
      {
        name: "description",
        content: "Your personal records and strength trends in Prime Fitness.",
      },
      { property: "og:title", content: "Progress — Prime Fitness" },
      {
        property: "og:description",
        content: "Your personal records and strength trends in Prime Fitness.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
  validateSearch: (
    raw: Record<string, unknown>,
  ): { section?: "overview" | "strength" | "body" | "photos" | "cardio" | undefined } => ({
    section: pageSection(
      raw["section"],
      ["overview", "strength", "body", "photos", "cardio"],
      "overview",
    ),
  }),
});

function Page() {
  const { user } = Route.useRouteContext();
  const { t, locale, l } = useI18n();
  const { data: me } = useMe(user.id);
  const { data: features } = useTrainingFeatures(user.id);
  const units = useUnits(user.id);
  const wu = weightUnit(units);
  const search = Route.useSearch(),
    navigate = Route.useNavigate(),
    section = search.section ?? "overview";
  const today = useActivityDay();
  const [visited, setVisited] = useState(() => new Set([section]));
  useEffect(() => {
    setVisited((current) => (current.has(section) ? current : new Set([...current, section])));
  }, [section]);
  const [exerciseQuery, setExerciseQuery] = useState("");
  const [period, setPeriod] = useState("90");
  const overview = useQuery({
    queryKey: qk.progress(user.id, "overview", today),
    enabled: section === "overview",
    queryFn: () => loadProgressOverview(user.id, today),
  });
  const [picked, setPicked] = useState("");
  const [loadConvention, setLoadConvention] = useState("");

  const { data, error, isPending, refetch } = useQuery({
    queryKey: qk.progress(user.id, "strength"),
    enabled: section === "strength",
    queryFn: () => loadStrengthHistory(user.id),
  });

  const conventions = [
    ...new Set(
      (data?.sets ?? [])
        .filter(
          (set) =>
            (set.logging_mode ?? "weighted_reps") === "weighted_reps" &&
            (set.side ?? "bilateral") === "bilateral" &&
            (set.set_role ?? "working") === "working",
        )
        .map((set) => set.load_convention ?? "external_total"),
    ),
  ];
  const recordConvention = conventions.includes(loadConvention)
    ? loadConvention
    : (conventions.at(-1) ?? "external_total");
  const compatibleSets = useMemo(
    () =>
      (data?.sets ?? []).filter(
        (set) => (set.load_convention ?? "external_total") === recordConvention,
      ),
    [data, recordConvention],
  );
  const prs = useMemo(() => personalRecords(compatibleSets), [compatibleSets]);
  const name = (id: string) => {
    const snapshot = data?.sets.find((s) => s.exercise_id === id && s.workout_exercises)
      ?.workout_exercises?.snapshot as { name_en: string; name_ar: string | null } | undefined;
    const e = snapshot ?? data?.exercises.find((x) => x.id === id);
    return displayName((locale === "ar" && e?.name_ar) || e?.name_en) || "";
  };
  const prIds = [...prs.keys()].filter((id) =>
    normalizeExercise(name(id)).includes(normalizeExercise(exerciseQuery)),
  );
  const current = prIds.includes(picked) ? picked : prIds[0] || "";
  const series = useMemo(
    () =>
      dailyBest(compatibleSets, current).filter(
        (point) => period === "all" || point.date >= addDays(today, -Number(period)),
      ),
    [compatibleSets, current, period, today],
  );
  const fmt = (d: string) =>
    new Date(`${activityDay(d)}T12:00:00Z`).toLocaleDateString(l("en-GB", "ar-EG-u-nu-latn"), {
      timeZone: "Africa/Cairo",
      day: "numeric",
      month: "short",
    });

  return (
    <>
      <PageHeader title={t("progress")} />
      {error && (
        <p role="alert" className="text-destructive">
          {error.message}
        </p>
      )}
      <MemberSections
        appearance="segmented"
        label={l("Progress sections", "أقسام التقدم")}
        value={section}
        items={[
          ["overview", l("Overview", "ملخص")],
          ["strength", l("Strength", "القوة")],
          ...(features?.cardio ? [["cardio", l("Cardio", "الكارديو")] as const] : []),
          ["body", l("Body", "الجسم")],
          ["photos", l("Photos", "الصور")],
        ]}
        onSelect={(section) =>
          void navigate({ search: { section: section === "overview" ? undefined : section } })
        }
      />
      {section === "cardio" &&
        (features?.cardio ? (
          <CardioPanel userId={user.id} progressOnly />
        ) : (
          <p role="status" className="mt-5 text-sm text-muted-foreground">
            {l(
              "Cardio availability could not be confirmed. Reconnect or select another section.",
              "تعذر تأكيد إتاحة الكارديو. اتصل أو اختر قسماً آخر.",
            )}
          </p>
        ))}
      {section === "overview" && (
        <>
          <MuscleHeatmap userId={user.id} />
          {overview.isPending && (
            <LoadingPlaceholder label={l("Loading progress summary…", "جارٍ تحميل الملخص…")} />
          )}
          {overview.error && (
            <p role="alert">
              {l("Could not load summary.", "تعذر تحميل الملخص.")}
              <Button variant="outline" onClick={() => void overview.refetch()}>
                {l("Retry summary", "إعادة المحاولة")}
              </Button>
            </p>
          )}
          {!overview.isPending && <ProgressMetrics data={overview.data} />}
        </>
      )}
      {(section === "body" || visited.has("body")) && (
        <Activity mode={section === "body" ? "visible" : "hidden"}>
          <BodyProgress userId={user.id} />
          <WellnessCheckIn memberId={user.id} userId={user.id} />
        </Activity>
      )}
      {section === "strength" && (
        <>
          {isPending && <p role="status">{l("Loading strength history…", "جارٍ تحميل السجل…")}</p>}
          {!isPending && current && !series.length && (
            <p role="status" className="mt-3 text-sm text-muted-foreground">
              {l(
                "No trend entries in this period. Try All time.",
                "لا توجد بيانات في هذه الفترة. جرّب كل الوقت.",
              )}
            </p>
          )}
          {error && (
            <Button variant="outline" onClick={() => void refetch()}>
              {l("Retry strength", "إعادة المحاولة")}
            </Button>
          )}
          {/* A single stable control tree preserves keyboard focus even when a
              search has no matches. Plot/PR visibility never owns filter state. */}
          <section
            className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-5"
            data-stitch-strength-trend
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold">{t("strengthTrend")}</h2>
              {!!series.length && (
                <div className="text-end">
                  <p className="text-xs text-muted-foreground">{t("est1rm")}</p>
                  <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
                    <bdi>
                      {formatMeasure(displayWeight(series.at(-1)!.value, units))}{" "}
                      <span className="text-sm font-normal text-muted-foreground">{wu}</span>
                    </bdi>
                  </p>
                </div>
              )}
            </div>
            {/* Trend controls stay beside the chart without changing all-time PR evidence. */}
            <label className="mt-4 block text-sm">
              {t("exercise")}
              <NativeSelect
                aria-label={t("exercise")}
                className="sm:w-auto sm:max-w-sm"
                value={current}
                onChange={(e) => setPicked(e.target.value)}
              >
                {prIds.map((id) => (
                  <option key={id} value={id}>
                    {name(id)}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <div
              role="group"
              aria-label={l("Trend period", "فترة الرسم")}
              className="sliding-selection mt-3 flex gap-2"
            >
              {/* Period selection changes the view only; historical records remain untouched. */}
              <SelectionIndicator />
              {(["30", "90", "all"] as const).map((value) => (
                <Button
                  key={value}
                  variant="secondary"
                  aria-pressed={period === value}
                  onClick={() => setPeriod(value)}
                  className={
                    period === value ? "bg-raised text-foreground" : "text-muted-foreground"
                  }
                >
                  {value === "all" ? l("All time", "كل الوقت") : value + " " + l("days", "يوماً")}
                </Button>
              ))}
            </div>
            <details className="mt-3 rounded-lg bg-card px-3">
              <summary className="min-h-11 cursor-pointer py-3 text-sm">
                {l("More strength filters", "فلاتر إضافية")}
              </summary>
              {conventions.length > 0 && (
                <label className="mt-4 block text-sm min-w-0 max-w-full">
                  {l("Record load convention", "أساس الحمل للأرقام القياسية")}
                  <NativeSelect
                    className="mt-2"
                    value={recordConvention}
                    aria-label={l("Record load convention", "أساس الحمل للأرقام القياسية")}
                    onChange={(event) => setLoadConvention(event.target.value)}
                  >
                    {conventions.map((value) => (
                      <option key={value} value={value}>
                        {trainingLabel(value, locale)}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              )}
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm">
                  {l("Search strength exercises", "البحث في التمارين")}
                  <Input
                    className="mt-1"
                    value={exerciseQuery}
                    onChange={(e) => setExerciseQuery(e.target.value)}
                  />
                </label>
                <label className="text-sm min-w-0 max-w-full block">
                  {l("Trend period", "فترة الرسم")}
                  <NativeSelect
                    className="mt-2"
                    value={period}
                    onChange={(e) => setPeriod(e.target.value)}
                  >
                    <option value="30">30 {l("days", "يوماً")}</option>
                    <option value="90">90 {l("days", "يوماً")}</option>
                    <option value="all">{l("All time", "كل الوقت")}</option>
                  </NativeSelect>
                </label>
              </div>
            </details>
            <p className="mt-2 text-xs text-muted-foreground">
              {l(
                "Records are all-time; the period changes the trend only. Includes imported history.",
                "الأرقام القياسية لكل الوقت؛ الفترة تغيّر الرسم فقط. يشمل السجل الجلسات المستوردة.",
              )}
            </p>
            {series.length > 1 && (
              <RecordComparison
                before={{
                  date: series[0]!.date,
                  value: formatMeasure(displayWeight(series[0]!.value, units)),
                }}
                after={{
                  date: series.at(-1)!.date,
                  value: formatMeasure(displayWeight(series.at(-1)!.value, units)),
                }}
                unit={wu}
              />
            )}
            {series.length > 1 && (
              <DeferredProgressChart
                series={series.map((point) => ({
                  ...point,
                  value: formatMeasure(displayWeight(point.value, units)),
                }))}
                label={t("est1rm")}
                unit={wu}
              />
            )}
            {series.length === 1 && (
              <p className="mt-4 rounded-lg bg-background p-4 text-sm text-muted-foreground">
                {l(
                  "One record available. Complete another session to show a strength trend.",
                  "سجل واحد متاح. أكمل جلسة أخرى لإظهار اتجاه القوة.",
                )}
              </p>
            )}
          </section>

          {data && (
            <ModeRecords
              sets={
                (data?.sets ?? []).filter((set) =>
                  normalizeExercise(name(set.exercise_id)).includes(
                    normalizeExercise(exerciseQuery),
                  ),
                ) as (PerformanceSet & { exercise_id: string })[]
              }
              name={name}
              memberName={me?.profile?.display_name ?? ""}
              units={units}
            />
          )}
          {!isPending &&
            !error &&
            (prIds.length === 0 ? (
              <p className="mt-6 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                {l(
                  "No bilateral weighted records for this convention. Timed, bodyweight and side records appear above when available.",
                  "لا توجد أرقام ثنائية بأوزان لهذا الأساس. تُعرض أرقام الثبات ووزن الجسم والجانبين أعلاه عند توفرها.",
                )}
              </p>
            ) : (
              <>
                <section className="mt-6 rounded-xl border border-border bg-card">
                  <h2 className="flex items-center gap-2 px-5 pt-5 font-display text-lg font-bold">
                    <Trophy className="h-5 w-5 text-gold" />
                    {t("records")}
                  </h2>
                  <ul className="m-3 space-y-2">
                    {prIds.map((id) => {
                      const p = prs.get(id)!;
                      return (
                        <li
                          key={id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-background p-3 text-sm"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-medium">{name(id)}</p>
                            <p className="text-xs text-muted-foreground">{fmt(p.date)}</p>
                          </div>
                          <div className="text-end tabular-nums">
                            <p className="font-semibold">
                              {formatMeasure(displayWeight(p.bestWeight, units))} {wu} ×{" "}
                              {p.bestReps}
                            </p>
                            <p className="text-xs text-gold">
                              {t("est1rm")} {formatMeasure(displayWeight(p.best1rm, units))} {wu}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              </>
            ))}
          {!!series.length && (
            <details className="mt-4 rounded-xl border border-border bg-card p-4">
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">
                {l("Trend data", "بيانات الرسم")}
              </summary>
              <div className="overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <caption className="mb-2 text-start">
                    {l("Trend data: estimated 1RM", "بيانات الرسم: أقصى تكرار تقديري")}
                  </caption>
                  <thead>
                    <tr>
                      <th className="p-2 text-start">{l("Date", "التاريخ")}</th>
                      <th className="p-2 text-start">{wu}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {series.map((point) => (
                      <tr key={point.date}>
                        <td className="p-2">{fmt(point.date)}</td>
                        <td className="p-2 tabular-nums">
                          {formatMeasure(displayWeight(point.value, units))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {current && prs.get(current) && (
            <div className="mt-4">
              <ShareAchievement
                name={me?.profile?.display_name || t("member")}
                title={name(current)}
                detail={`${t("records")}: ${formatMeasure(displayWeight(prs.get(current)!.bestWeight, units))} ${wu}`}
              />
            </div>
          )}
          {current && data && (
            <StrengthEvidence key={current} sets={data.sets} exerciseId={current} units={units} />
          )}
        </>
      )}
      {(section === "photos" || visited.has("photos")) && (
        <Activity mode={section === "photos" ? "visible" : "hidden"}>
          <ProgressPhotos userId={user.id} />
        </Activity>
      )}
    </>
  );
}
