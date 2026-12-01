import { numberLocale } from "@/lib/number-locale";
import { useXpRules } from "@/hooks/use-xp-rules";
import { useI18n } from "@/lib/i18n";

const cairoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

export function XpGuide() {
  const { locale, l } = useI18n();
  const { data, isError } = useXpRules();
  const number = (value: number) => value.toLocaleString(numberLocale(locale));
  // Quest XP counts only once quests pay, so the pace never promises an unpaid bonus.
  const questsPay = !!data?.quest_effective_from && data.quest_effective_from <= cairoToday();
  const quests = questsPay ? 3 * (data.quest_xp ?? 0) + (data.quest_week_xp ?? 0) : 0;
  const weekly = data
    ? 4 * (data.workout_xp ?? 0) +
      7 * (data.nutrition_day_xp ?? 0) +
      (data.body_week_xp ?? 0) +
      quests
    : 0;
  return (
    <section
      className="mt-6 rounded-2xl border border-gold/30 bg-card p-5"
      aria-labelledby="xp-guide-title"
    >
      <h2 id="xp-guide-title" className="font-display text-lg font-bold">
        {l("Earn your next level", "اكسب مستواك التالي")}
      </h2>
      {!data ? (
        <p className="mt-2 text-sm text-muted-foreground" role="status">
          {isError
            ? l("Couldn't load how you earn XP.", "تعذر تحميل طرق كسب نقاط الخبرة.")
            : l("Loading XP rules…", "جارٍ تحميل قواعد الخبرة…")}
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            <bdi>{number(data.level_100_xp ?? 0)} XP</bdi> · {l("Level 100", "المستوى 100")}
            {" · "}
            {l("Prime Legend: Levels 91–100", "أسطورة برايم: المستويات 91–100")}
          </p>
          <dl className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              [
                l("Completed workout", "تمرين مكتمل"),
                data.workout_xp,
                l(
                  `One per day · up to ${data.workout_weekly_cap} per week`,
                  `مرة يومياً · حتى ${data.workout_weekly_cap} أسبوعياً`,
                ),
              ],
              [
                l("Nutrition logging day", "يوم تسجيل التغذية"),
                data.nutrition_day_xp,
                l("Once per day, regardless of meal count", "مرة يومياً مهما كان عدد الوجبات"),
              ],
              [
                l("Body check-in", "قياس الجسم"),
                data.body_week_xp,
                l("Once per week · optional", "مرة أسبوعياً · اختياري"),
              ],
              ...(data.cardio_xp
                ? [
                    [
                      l("Cardio day", "يوم كارديو"),
                      data.cardio_xp,
                      l(
                        `${data.cardio_min_minutes}+ minutes a day · up to ${data.cardio_weekly_cap} per week`,
                        `${data.cardio_min_minutes} دقيقة أو أكتر في اليوم · حتى ${data.cardio_weekly_cap} أسبوعياً`,
                      ),
                    ],
                  ]
                : []),
              ...(data.challenge_xp
                ? [
                    [
                      l("Finished challenge", "تحدي خلص"),
                      data.challenge_xp,
                      l(
                        `Goal met with a friend, ${data.challenge_min_days}+ days, and you took part · up to ${data.challenge_weekly_cap} per week, paid after it ends`,
                        `الهدف اتحقق مع صاحب، ${data.challenge_min_days} أيام أو أكتر، وانت شاركت · حتى ${data.challenge_weekly_cap} في الأسبوع، بتتصرف بعد ما يخلص`,
                      ),
                    ],
                  ]
                : []),
            ].map(([title, xp, detail]) => (
              <div key={String(title)} className="rounded-xl border border-border p-3">
                <dt className="text-sm font-semibold">{title}</dt>
                <dd className="mt-1 text-xl font-bold tabular-nums text-gold">
                  <bdi>+{number(Number(xp))} XP</bdi>
                </dd>
                <dd className="mt-1 text-xs text-muted-foreground">{detail}</dd>
              </div>
            ))}
          </dl>
          {questsPay && (
            <p className="mt-4 text-sm text-muted-foreground" data-xp-guide-quests>
              {l(
                `Weekly quests: +${number(data.quest_xp ?? 0)} XP each, and +${number(data.quest_week_xp ?? 0)} XP when all three are done.`,
                `مهام الأسبوع: ${number(data.quest_xp ?? 0)} نقطة لكل مهمة، و${number(data.quest_week_xp ?? 0)} نقطة عند إنجاز الثلاث.`,
              )}
            </p>
          )}
          <p className="mt-4 text-sm text-muted-foreground">
            {questsPay
              ? l(
                  `Four workouts, seven nutrition days, one check-in and the weekly quests earn ${number(weekly)} XP a week—about one year to Level 100 from zero, with milestone bonuses. Your pace can vary. Rest days are part of the plan.`,
                  `أربعة تمارين وسبعة أيام تغذية وقياس واحد ومهام الأسبوع تمنحك ${number(weekly)} نقطة أسبوعياً، أي نحو عام من الصفر للمستوى 100 مع مكافآت الإنجازات. قد تختلف سرعتك. أيام الراحة جزء من الخطة.`,
                )
              : l(
                  `Four workouts, seven nutrition days and one check-in earn ${number(weekly)} XP a week—about one year to Level 100 from zero, with milestone bonuses. Your pace can vary. Rest days are part of the plan.`,
                  `أربعة تمارين وسبعة أيام تغذية وقياس واحد تمنحك ${number(weekly)} نقطة أسبوعياً، أي نحو عام من الصفر للمستوى 100 مع مكافآت الإنجازات. قد تختلف سرعتك. أيام الراحة جزء من الخطة.`,
                )}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            {l(
              `Weeks run Monday–Sunday in Cairo time. Eligible offline logs sync for up to ${data.offline_grace_days} days; earlier history stays saved without new XP. Deleting and restoring logs does not reset reward limits. Body rewards recognize tracking, not weight loss.`,
              `الأسبوع من الاثنين للأحد بتوقيت القاهرة. تُحتسب السجلات المؤهلة غير المتصلة خلال ${data.offline_grace_days} أيام؛ يبقى السجل الأقدم محفوظاً دون خبرة جديدة. الحذف والاستعادة لا يعيدان حدود المكافآت. مكافأة القياس للتسجيل وليست لفقدان الوزن.`,
            )}
          </p>
        </>
      )}
    </section>
  );
}
