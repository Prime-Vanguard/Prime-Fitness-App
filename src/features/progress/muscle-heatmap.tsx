import { ForgeBand } from "@/components/forge-band";
import { ChevronDown } from "lucide-react";
import { fetchAll } from "@/lib/pagination";
import { useUnits } from "@/hooks/use-units";
import { displayWeight, weightUnit } from "@/lib/units";
import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { weekStart } from "@/features/rewards/streaks";
import {
  MUSCLES,
  MUSCLE_AR as names,
  muscleVolume,
  type Muscle,
} from "@/features/progress/muscle-volume";
import { useI18n } from "@/lib/i18n";
import { numberLocale } from "@/lib/number-locale";
import { useActivityDay } from "@/hooks/use-activity-day";
import { MuscleBodyDiagram } from "@/features/progress/muscle-body-diagram";
import { Button } from "@/components/ui/button";

export function MuscleHeatmap({ userId }: { userId: string }) {
  const { locale, l } = useI18n();
  const units = useUnits(userId);
  const [selected, setSelected] = useState<Muscle>("chest");
  const today = useActivityDay();
  const monday = weekStart(today);
  const { data, error, isPending, isFetching, refetch } = useQuery({
    queryKey: ["muscle-volume", userId, monday],
    queryFn: async () => {
      const since = new Date(new Date(`${monday}T00:00:00Z`).getTime() - 86400000).toISOString();
      const [ex, all] = await Promise.all([
        fetchAll(
          (from, to) => supabase.from("exercises").select("id,muscle").order("id").range(from, to),
          (r) => r.id,
        ),
        fetchAll(
          (from, to) =>
            supabase
              .from("set_logs")
              .select("*,workout_sessions!inner(finished_at),workout_exercises(snapshot)")
              .eq("member_id", userId)
              .not("workout_sessions.finished_at", "is", null)
              .gte("created_at", since)
              .order("created_at")
              .order("id")
              .range(from, to),
          (r) => r.id,
        ),
      ]);
      const rows = all.filter((s) => {
        const day = new Date(s.created_at).toLocaleDateString("en-CA", {
          timeZone: "Africa/Cairo",
        });
        return day >= monday && day <= today;
      });
      return muscleVolume(
        rows.map((s) => ({
          ...s,
          logging_mode: s.logging_mode as "weighted_reps" | "bodyweight_reps" | "timed",
          set_role: s.set_role as "working" | "warmup" | "drop",
          side: s.side as "bilateral" | "left" | "right",
          load_convention: s.load_convention as "external_total" | "per_hand" | "bodyweight",
          muscle:
            (s.workout_exercises?.snapshot as { muscle?: string } | null)?.muscle ??
            ex.find((e) => e.id === s.exercise_id)?.muscle ??
            "",
        })),
        ex,
      );
    },
  });
  const label = (m: Muscle) =>
    locale === "ar" ? names[m] : m.charAt(0).toUpperCase() + m.slice(1);
  const volume = data?.groups[selected];
  return (
    <ForgeBand className="mt-5 sm:p-6" data-stitch-muscle-volume>
      <h2 className="font-display text-xl font-bold">
        {l("This week's muscle volume", "حجم تدريب العضلات هذا الأسبوع")}
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {l("Monday to Sunday, Cairo time.", "من الاثنين للأحد بتوقيت القاهرة.")}
      </p>
      {/* A failed refresh does not invalidate previously loaded results or selection. */}
      {error && (
        <div role="alert" className="mt-3 space-y-2 text-sm">
          <p>
            {data
              ? l(
                  "Could not refresh weekly volume. Showing the last loaded results.",
                  "تعذر تحديث حجم التدريب. تُعرض آخر النتائج المحمّلة.",
                )
              : l("Could not load weekly volume.", "تعذر تحميل حجم التدريب.")}
          </p>
          <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            {l("Retry weekly volume", "إعادة تحميل حجم التدريب")}
          </Button>
        </div>
      )}
      {(!error || data) && (
        <>
          {isPending && (
            <p role="status" className="mt-3 text-sm">
              {l("Loading volume…", "جارٍ تحميل الحجم…")}
            </p>
          )}
          {data && (
            <MuscleBodyDiagram
              sets={Object.fromEntries(MUSCLES.map((m) => [m, data?.groups[m].sets ?? 0]))}
              selected={selected}
              onSelect={setSelected}
              locale={locale}
            />
          )}
          {/* With nothing logged this week a zero readout adds nothing; the empty note below says what to do. */}
          {data && MUSCLES.some((m) => data.groups[m].sets > 0) && (
            <p className="surface-inset mt-4 p-3 text-sm" aria-live="polite">
              <strong>{label(selected)}</strong>:{" "}
              <bdi>
                {volume?.sets ?? 0} {l("sets", "مجموعات")} ·{" "}
                {Math.round(displayWeight(volume?.kg ?? 0, units)).toLocaleString(
                  numberLocale(locale),
                )}{" "}
                {weightUnit(units)} · {volume?.seconds ?? 0} {l("s hold", "ث ثبات")}
              </bdi>
            </p>
          )}
          {data && !MUSCLES.some((m) => data.groups[m].sets > 0) && (
            <p className="mt-4 text-sm text-muted-foreground">
              {l(
                "Finish a workout this week and the muscles you trained light up here.",
                "خلّص تمرين الأسبوع ده والعضلات اللي اتمرنت هتنوّر هنا.",
              )}
            </p>
          )}
          {data && (
            // Ranked by working sets; every muscle stays a button so the map works by keyboard.
            <ul className="mt-5 flex flex-wrap gap-3" data-muscle-controls>
              {[...MUSCLES]
                .sort((x, y) => data.groups[y].sets - data.groups[x].sets)
                .map((m, index, sorted) => {
                  const g = data.groups[m];
                  const worked = g.sets > 0;
                  const ring = `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold border ${selected === m ? "border-gold" : "border-transparent"}`;
                  // Trained muscles get a full row; the rest collapse into small buttons.
                  return worked ? (
                    <li key={m} className="basis-full">
                      <button
                        type="button"
                        aria-pressed={selected === m}
                        onClick={() => setSelected(m)}
                        className={`surface-inset flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-start text-sm ${ring}`}
                      >
                        <span className="font-semibold">{label(m)}</span>
                        <bdi className="text-xs tabular-nums">
                          {g.sets} {l("sets", "مجموعات")}
                          {g.kg > 0 &&
                            ` · ${Math.round(displayWeight(g.kg, units)).toLocaleString(numberLocale(locale))} ${weightUnit(units)}`}
                          {g.seconds > 0 && ` · ${g.seconds} ${l("s", "ث")}`}
                        </bdi>
                      </button>
                    </li>
                  ) : (
                    <Fragment key={m}>
                      {index > 0 && data.groups[sorted[index - 1]!].sets > 0 && (
                        <li className="basis-full pt-1 text-xs text-muted-foreground">
                          {l("Not trained this week", "ما اتمرنتش الأسبوع ده")}
                        </li>
                      )}
                      <li>
                        <button
                          type="button"
                          aria-pressed={selected === m}
                          onClick={() => setSelected(m)}
                          className={`surface-inset min-h-11 px-3 py-2 text-xs text-muted-foreground ${ring}`}
                        >
                          {label(m)}
                        </button>
                      </li>
                    </Fragment>
                  );
                })}
            </ul>
          )}
          {!!data?.unmapped && (
            <p className="mt-3 text-xs text-muted-foreground">
              {data.unmapped}{" "}
              {l(
                "sets have an unrecognized muscle label and are not mapped.",
                "مجموعات بوسم عضلي غير معروف لم تُعرض.",
              )}
            </p>
          )}
          <details className="mt-4 text-xs text-muted-foreground" data-muscle-breakdown>
            <summary className="disclosure-trigger flex min-h-11 cursor-pointer items-center gap-2 py-3 text-sm font-semibold text-foreground">
              <ChevronDown aria-hidden className="disclosure-chevron size-4 shrink-0" />
              {l("How it's calculated", "طريقة الحساب")}
            </summary>
            <p>
              {l(
                "Completed working sets only; a single side counts as half a set. Drop volume stays grouped, and timed work is measured in seconds. Volume is reps × weight. Gold means more sets; it is not recovery advice.",
                "مجموعات العمل المكتملة فقط؛ الجانب الواحد نصف مجموعة. حجم الدروب مجمع، والثبات بالثواني. الحجم = التكرارات × الوزن. الذهبي يعني مجموعات أكتر، ومش نصيحة للتعافي.",
              )}
            </p>
          </details>
        </>
      )}
    </ForgeBand>
  );
}
