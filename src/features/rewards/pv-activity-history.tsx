import type { useGamification } from "@/hooks/use-gamification";
import { useActivityDay } from "@/hooks/use-activity-day";
import { friendlyDay } from "@/lib/dates";
import { useI18n, type TKey } from "@/lib/i18n";
import { numberLocale } from "@/lib/number-locale";
import type { PvActivity } from "./load-pv-activity";
import { statusCls } from "./reward-status";

type Titled = { title_en: string; title_ar: string | null } | null;

/** Earn PV tab history: the member's PV claims and recent XP entries. */
export function PvActivityHistory({
  data,
  gamification: g,
  title,
}: {
  data: PvActivity | undefined;
  gamification: ReturnType<typeof useGamification>["data"];
  title: (x: Titled) => string;
}) {
  const { t, l, locale } = useI18n();
  const today = useActivityDay();
  const number = (n: number) => n.toLocaleString(numberLocale(locale));
  const xpSource = (source: string) =>
    ({
      workout: l("Workout", "تمرين"),
      nutrition_day: l("Nutrition day", "يوم تغذية"),
      body_check: l("Body check", "قياس الجسم"),
      cardio: l("Cardio day", "يوم كارديو"),
      challenge: l("Challenge finished", "تحدي خلص"),
      badge: l("Badge bonus", "مكافأة وسام"),
      quest: l("Weekly quest", "مهمة الأسبوع"),
      quest_week: l("Weekly campaign", "حملة الأسبوع"),
      level_curve_transition: l("Previous level protection", "حماية المستوى السابق"),
    })[source.split(":")[0]!] ?? l("Bonus", "مكافأة");
  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2">
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-lg font-bold">{t("myClaims")}</h2>
        {data?.claims.length === 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            {l(
              "No claims yet. Pick a task above and claim its PV.",
              "لا توجد طلبات بعد. اختر مهمة بالأعلى واطلب نقاطها.",
            )}
          </p>
        )}
        <ul className="mt-3 space-y-2 text-sm">
          {data?.claims.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-3">
              <div>
                <p>{title(c.pv_tasks)}</p>
                <time dateTime={c.created_at} className="text-xs text-muted-foreground">
                  {friendlyDay(c.created_at, locale, today)}
                </time>
                {c.review_note && <p className="text-xs text-muted-foreground">{c.review_note}</p>}
              </div>
              <span className={`rounded-full px-2 py-0.5 text-xs ${statusCls[c.status] ?? ""}`}>
                {t(c.status as TKey)}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-lg font-bold">{t("recentXp")}</h2>
        {g?.recent.length === 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            {l(
              "No XP yet. Finish a workout or log food to earn your first.",
              "لا توجد نقاط خبرة بعد. أنهِ تمريناً أو سجّل طعامك لتكسب أولها.",
            )}
          </p>
        )}
        <ul className="mt-3 space-y-2 text-sm">
          {g?.recent.map((x) => (
            <li
              key={x.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-background p-3"
            >
              <span>
                {xpSource(x.source)}
                <time dateTime={x.created_at} className="block text-xs text-muted-foreground">
                  {friendlyDay(x.created_at, locale, today)}
                </time>
              </span>
              <bdi className="tabular-nums text-gold">
                +{number(x.amount)} {t("xp")}
              </bdi>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
