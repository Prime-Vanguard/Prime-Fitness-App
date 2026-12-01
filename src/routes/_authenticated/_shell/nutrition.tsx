import { FoodSaveState } from "@/features/nutrition/food-save-state";
import { useWaterGoal } from "@/features/nutrition/water-goal";
import { useRecordFeedback } from "@/hooks/use-record-feedback";
import { createFileRoute } from "@tanstack/react-router";
import { Droplet, Trash2, Pencil, Plus } from "lucide-react";
import { WaterTank } from "@/features/nutrition/water-tank";
import { WaterEntries } from "@/features/nutrition/water-entries";
import { foodUndoEntries, type FoodUndo } from "@/features/nutrition/nutrition-entries";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n, type TKey } from "@/lib/i18n";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { activityDay } from "@/lib/dates";
import { useActivityDay } from "@/hooks/use-activity-day";
import { validActivityDate } from "@/features/programs/training-search";
import { MEALS, type NutritionSearch } from "@/features/nutrition/contracts";
import { useNutritionData } from "@/features/nutrition/use-nutrition-data";
import { useNutritionWorkflow } from "@/features/nutrition/use-nutrition-workflow";
import { NutritionSummary } from "@/features/nutrition/nutrition-summary";
import { NutritionLoading } from "@/features/nutrition/nutrition-loading";
import { NutritionDateNav } from "@/features/nutrition/nutrition-date-nav";
import { NutritionEntrySheet } from "@/features/nutrition/nutrition-entry-sheet";
import { MealCopyReview } from "@/features/nutrition/meal-copy-review";

export const Route = createFileRoute("/_authenticated/_shell/nutrition")({
  validateSearch: (raw: Record<string, unknown>): NutritionSearch => ({
    day: validActivityDate(raw["day"]) && raw["day"] <= activityDay() ? raw["day"] : undefined,
    entry: ["search", "recent", "favorites", "quick"].includes(String(raw["entry"]))
      ? (raw["entry"] as NutritionSearch["entry"])
      : undefined,
    meal: ["breakfast", "lunch", "dinner", "snack"].includes(String(raw["meal"]))
      ? String(raw["meal"])
      : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Nutrition — Prime Fitness" },
      { name: "description", content: "Log meals, macros and water against your daily targets." },
      { property: "og:title", content: "Nutrition — Prime Fitness" },
      {
        property: "og:description",
        content: "Log meals, macros and water against your daily targets.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const today = activityDay;

function Page() {
  const { user } = Route.useRouteContext();
  const { data: features } = useTrainingFeatures(user.id);
  const [waterGoal, setWaterGoal] = useWaterGoal(user.id);
  const currentDay = useActivityDay();
  const { t, locale, l } = useI18n();
  const search = Route.useSearch(),
    navigate = Route.useNavigate();
  const day = search.day ?? currentDay;
  const offline = features?.offline === true;
  const {
    local,
    data,
    dayStates,
    totalsAvailable,
    loadError,
    isFetching,
    retryNutrition,
    refresh,
  } = useNutritionData(user.id, day, currentDay, offline);
  const workflow = useNutritionWorkflow({
    userId: user.id,
    day,
    search,
    offline,
    refresh,
    navigate: (options) => navigate(options),
  });
  const { waterPulse, adding, mutationError, openEntry, beginEdit, del, addWater } = workflow;
  const setDay = (next: string) =>
    void navigate({
      search: { ...search, day: next === currentDay ? undefined : next, entry: undefined },
    });
  const sum = (k: "calories" | "protein_g" | "carbs_g" | "fat_g") =>
    (data?.food ?? []).reduce((a, x) => a + Number(x[k]), 0);
  const water = (data?.water ?? []).reduce((a, x) => a + x.ml, 0);
  const tg = data?.targets;
  const hasEntries = !!data?.food.length || !!data?.water.length;
  // Keep partial device records visible while a network read is in progress.
  const loadingTotals = !totalsAvailable && isFetching && !loadError;
  const feedbackRef = useRecordFeedback(
    `${user.id}:${day}`,
    data?.food.map((row) => ({
      id: row.id,
      value: JSON.stringify([
        row.name,
        row.calories,
        row.protein_g,
        row.carbs_g,
        row.fat_g,
        row.meal,
      ]),
    })),
  );
  let undos: FoodUndo[] = [];
  let recoveryError = "";
  try {
    undos = foodUndoEntries(local.references);
  } catch {
    recoveryError = l(
      "Could not read recovery data. Export device data before removing it.",
      "تعذر قراءة بيانات الاستعادة. صدّر نسخة الجهاز قبل إزالتها.",
    );
  }

  return (
    <div ref={feedbackRef} className="app-page-flow">
      <PageHeader title={t("nutrition")} />
      {(mutationError || recoveryError) && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {locale === "ar"
            ? recoveryError || "تعذر تنفيذ التغيير. حدّث البيانات وأعد المحاولة."
            : mutationError || recoveryError}
        </p>
      )}
      {!!undos.length && (
        <section
          aria-label={l("Deleted food recovery", "استعادة الطعام المحذوف")}
          className="mt-4 space-y-3 rounded-xl border border-gold/40 p-4"
        >
          {undos.map((undo) => (
            <div key={undo.token} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 break-words">
                {undo.record.name} · {undo.record.log_date} ·{" "}
                {undo.status === "deleting"
                  ? l("Deletion status unconfirmed", "حالة الحذف غير مؤكدة")
                  : undo.mode === "queued"
                    ? l("Removed on device; Undo available", "أُزيل من الجهاز؛ الاستعادة متاحة")
                    : l("Deleted; Undo available", "حُذف؛ الاستعادة متاحة")}
              </span>
              {undo.status === "deleting" && (
                <Button
                  variant="outline"
                  disabled={adding}
                  onClick={() => void workflow.finishDeletion(undo)}
                >
                  {l("Check deletion", "تحقق من الحذف")}
                </Button>
              )}
              <Button
                variant="outline"
                disabled={adding}
                aria-label={`${l("Undo delete", "استعادة")} ${undo.record.name}`}
                onClick={() => void workflow.restore(undo)}
              >
                {l("Undo", "استعادة")}
              </Button>
              <Button
                variant="ghost"
                disabled={adding}
                aria-label={`${l("Dismiss undo", "تجاهل الاستعادة")} ${undo.record.name}`}
                onClick={() => void workflow.dismiss(undo)}
              >
                {l("Dismiss", "تجاهل")}
              </Button>
            </div>
          ))}
        </section>
      )}
      {loadError && (
        <p role="alert">
          {l(
            "Couldn't refresh. You're seeing what's saved on this phone.",
            "تعذر التحديث. بتشوف المحفوظ على موبايلك.",
          )}
          <Button variant="outline" onClick={() => void retryNutrition()}>
            {l("Retry nutrition", "إعادة المحاولة")}
          </Button>
        </p>
      )}
      {features?.offline && (
        <p className="mt-2 text-xs text-muted-foreground">
          {l(
            "The last 7 days work offline. XP arrives after you reconnect.",
            "آخر 7 أيام شغالة من غير نت. الـXP بتوصل بعد ما ترجع أونلاين.",
          )}{" "}
          {local.lastSync
            ? new Date(local.lastSync).toLocaleString(l("en-GB", "ar-EG-u-nu-latn"), {
                timeZone: "Africa/Cairo",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })
            : l("Not yet synced", "لم تتم المزامنة")}
        </p>
      )}
      <NutritionDateNav day={day} today={currentDay} onSelect={setDay} days={dayStates} />
      <Button
        className="mt-4 min-h-12 w-full font-heading text-base font-bold"
        onClick={() => openEntry("quick")}
      >
        <Plus aria-hidden className="size-5" />
        {t("addFood")}
      </Button>
      <div className="mt-4">
        {loadingTotals && !hasEntries ? (
          <NutritionLoading
            label={l("Loading nutrition totals…", "جارٍ تحميل إجماليات التغذية…")}
          />
        ) : (
          !totalsAvailable && (
            <p role="status" className="col-span-full text-sm">
              {locale === "ar"
                ? loadingTotals
                  ? "جارٍ تحميل إجماليات التغذية…"
                  : "بنعرض المسجل على موبايلك بس. اتصل بالنت للإجمالي الكامل."
                : loadingTotals
                  ? "Loading nutrition totals…"
                  : "Showing only what's on this phone. Reconnect for full totals."}
            </p>
          )
        )}
        {(totalsAvailable || hasEntries) && (
          <NutritionSummary
            complete={totalsAvailable}
            totals={{
              calories: sum("calories"),
              protein_g: sum("protein_g"),
              carbs_g: sum("carbs_g"),
              fat_g: sum("fat_g"),
            }}
            targets={tg}
          />
        )}
      </div>

      <section
        id="water"
        className="mt-4 scroll-mt-24 space-y-3 rounded-xl bg-card p-4"
        aria-label={t("water")}
      >
        {(totalsAvailable || !!data?.water.length) && (
          <WaterTank
            value={water}
            target={tg === undefined ? undefined : (tg?.water_ml ?? null)}
            pulse={waterPulse}
            inline
            ownGoal={waterGoal}
            onOwnGoal={setWaterGoal}
          />
        )}
        <div className="grid grid-cols-3 gap-2">
          {[250, 500, 750].map((ml) => (
            <Button
              key={ml}
              variant="secondary"
              className="min-w-0 gap-1 px-1 text-xs"
              disabled={adding}
              onClick={() => addWater(ml)}
            >
              <Droplet aria-hidden className="h-4 w-4 shrink-0" />
              <bdi>+{ml}</bdi> {t("ml")}
            </Button>
          ))}
        </div>
        <div className="col-span-2">
          <WaterEntries
            user={user.id}
            rows={data?.water ?? []}
            references={local.references}
            queued={features?.offline === true}
            onChanged={refresh}
          />
        </div>
      </section>
      <NutritionEntrySheet
        userId={user.id}
        day={day}
        mode={search.entry}
        food={data?.food ?? []}
        model={workflow.entry}
        onMode={(entry) => void navigate({ search: { ...search, entry }, replace: true })}
      />
      <div className="mt-6" data-stitch-meals>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="font-heading text-base font-bold">{l("Meals", "الوجبات")}</h2>
          {/* Optional copying stays beside meal records as a secondary action. */}
          <MealCopyReview
            userId={user.id}
            day={day}
            meal={workflow.entry.selectedMeal}
            offline={offline}
            localFood={local.records.food_logs ?? []}
            onLogged={workflow.entry.onLogged}
            disabled={adding}
          />
        </div>
        <div className="divide-y divide-border rounded-xl bg-card px-3">
          {MEALS.map((m) => {
            const rows = data?.food.filter((x) => x.meal === m) ?? [];

            return (
              <section key={m} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <span
                      aria-hidden
                      className={
                        "size-2 rounded-full " +
                        (rows.length ? "bg-emerald-400" : "bg-muted-foreground")
                      }
                    />
                    {t(m as TKey)}
                  </h3>
                  <div className="flex items-center gap-1">
                    <p className="text-sm tabular-nums text-muted-foreground">
                      <bdi dir="ltr">
                        {totalsAvailable ? rows.reduce((sum, row) => sum + row.calories, 0) : "—"}
                      </bdi>
                      {totalsAvailable && " " + t("kcal")}
                    </p>
                    {/* One add control per meal; empty meals need no separate placeholder. */}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-gold"
                      aria-label={`${t("addFood")} ${t(m as TKey)}`}
                      onClick={() => openEntry("search", m)}
                    >
                      <Plus aria-hidden className="size-5" />
                    </Button>
                  </div>
                </div>
                <ul className="space-y-3 empty:hidden [&:not(:empty)]:mt-3">
                  {rows.map((x) => (
                    <li
                      key={x.id}
                      data-feedback-record={x.id}
                      className="space-y-2 rounded-lg bg-background p-3 text-sm"
                    >
                      <FoodSaveState
                        sending={local.queue.some(
                          (change) =>
                            change.entity === "food_logs" &&
                            change.record_id === x.id &&
                            change.status === "sending",
                        )}
                        pending={local.queue.some(
                          (change) => change.entity === "food_logs" && change.record_id === x.id,
                        )}
                        review={local.queue.some(
                          (change) =>
                            change.entity === "food_logs" &&
                            change.record_id === x.id &&
                            (change.status === "conflict" || change.status === "rejected"),
                        )}
                      />
                      <div className="flex items-start justify-between gap-3">
                        <span className="min-w-0 break-words font-medium">{x.name}</span>
                        <span className="shrink-0 tabular-nums">
                          {x.calories} {t("kcal")}
                        </span>
                      </div>
                      <span className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-muted-foreground">
                        {locale === "ar"
                          ? `${t("protein")} ${Number(x.protein_g)} · ${t("carbs")} ${Number(x.carbs_g)} · ${t("fat")} ${Number(x.fat_g)} ${t("grams")}`
                          : `P${Number(x.protein_g)} C${Number(x.carbs_g)} F${Number(x.fat_g)}`}
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={adding}
                          aria-label={`${l("Edit", "تعديل")} ${x.name}`}
                          onClick={() => void beginEdit(x)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`${t("delete")} ${x.name}`}
                          disabled={adding || !!recoveryError}
                          onClick={() => void del(x)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
      <p className="mt-8 text-xs text-muted-foreground">{t("nutritionSafety")}</p>
    </div>
  );
}
