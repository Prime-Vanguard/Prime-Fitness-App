import { useI18n } from "@/lib/i18n";
import { activityDay, addDays, shortDay } from "@/lib/dates";
import type { Units } from "@/lib/units";
import { NativeSelect } from "@/components/ui/native-select";
import type { CardioRecord } from "./model";
import { CARDIO_TARGETS, activeSeconds, weekMinutes } from "./cardio-target";

export function CardioSummary({
  records,
  units,
  available,
  loading,
  compact = false,
  syncing = false,
  target,
  onTarget,
}: {
  records: CardioRecord[];
  units: Units;
  available: boolean;
  loading: boolean;
  compact?: boolean;
  syncing?: boolean;
  target?: number | undefined;
  onTarget?: (minutes: number) => void;
}) {
  const { locale, l } = useI18n();
  const today = activityDay();
  const recent = records.filter((r) => r.log_date >= addDays(today, -6) && r.log_date <= today);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index - 6);
    return {
      date,
      minutes:
        recent.filter((r) => r.log_date === date).reduce((sum, r) => sum + activeSeconds(r), 0) /
        60,
    };
  });
  const peak = Math.max(1, ...days.map((day) => day.minutes));
  if (!available)
    return (
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="font-heading text-base font-bold">{l("Last 7 days", "آخر 7 أيام")}</h2>
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {loading
            ? l("Loading recorded activity…", "جارٍ تحميل النشاط المسجّل…")
            : l(
                "Couldn't load recent cardio. Reconnect, then refresh.",
                "تعذر تحميل الكارديو الأخير. اتصل بالنت وحدّث.",
              )}
        </p>
      </section>
    );
  if (compact)
    return (
      <section
        className="rounded-xl border border-border bg-card p-4"
        aria-label={l("Recent cardio summary", "ملخص الكارديو الأخير")}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm text-muted-foreground">{l("Last 7 days", "آخر 7 أيام")}</h2>
          <p className="font-semibold tabular-nums">
            {(recent.reduce((s, r) => s + activeSeconds(r), 0) / 60).toFixed(1)}{" "}
            {l("min recorded", "دقيقة مسجلة")}
          </p>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {recent.length} {recent.length === 1 ? l("session", "جلسة") : l("sessions", "جلسات")}
          {syncing && l(" · includes some still syncing", " · منها اللي لسه بيتزامن")}
        </p>
        {target && onTarget && (
          <div className="mt-4">
            <WeeklyTarget
              minutes={weekMinutes(records, today)}
              target={target}
              onTarget={onTarget}
              syncing={syncing}
            />
          </div>
        )}
      </section>
    );
  return (
    <section
      className="space-y-4 rounded-xl border border-border bg-card p-4"
      aria-label={l("Seven-day cardio activity", "نشاط الكارديو خلال سبعة أيام")}
    >
      <h2 className="font-heading text-base font-bold">{l("Last 7 days", "آخر 7 أيام")}</h2>
      <div className="grid grid-cols-3 gap-2">
        {[
          [String(recent.length), l("Sessions", "جلسات")],
          [
            (recent.reduce((s, r) => s + activeSeconds(r), 0) / 60).toFixed(1),
            l("Minutes", "دقائق"),
          ],
          [
            (
              recent.reduce((s, r) => s + (r.distance_m ?? 0), 0) /
              (units === "imperial" ? 1609.344 : 1000)
            ).toFixed(2),
            units === "imperial" ? "mi" : "km",
          ],
        ].map(([value, label]) => (
          <div key={label} className="min-w-0 rounded-lg bg-background p-3 text-center">
            <p className="break-words text-xl font-semibold tabular-nums" dir="ltr">
              {value}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      {recent.length > 0 ? (
        <div
          className="flex h-28 items-end gap-2"
          role="img"
          aria-label={
            l("Daily cardio minutes over seven days", "دقائق الكارديو اليومية خلال سبعة أيام") +
            ": " +
            days
              .map((day) => `${shortDay(day.date, locale)}: ${Math.round(day.minutes)}`)
              .join(", ")
          }
        >
          {days.map((day) => (
            <div
              key={day.date}
              className="flex h-full min-w-0 flex-1 flex-col justify-end text-center text-[10px] tabular-nums"
            >
              <span>{Math.round(day.minutes)}</span>
              <div
                className="mx-auto w-full max-w-9 rounded-t bg-emerald-400"
                style={{
                  height: `${(day.minutes / peak) * 65}%`,
                  minHeight: day.minutes > 0 ? 3 : 0,
                }}
              />
              <span className="mt-2 text-muted-foreground">
                {new Date(`${day.date}T12:00:00Z`).toLocaleDateString(
                  locale === "ar" ? "ar-EG" : "en-GB",
                  { timeZone: "UTC", weekday: "narrow" },
                )}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {l(
            "No cardio recorded in the last seven days.",
            "لم يتم تسجيل كارديو خلال الأيام السبعة الماضية.",
          )}
        </p>
      )}
      {target && onTarget ? (
        <WeeklyTarget
          minutes={weekMinutes(records, today)}
          target={target}
          onTarget={onTarget}
          syncing={syncing}
        />
      ) : (
        syncing && (
          <p className="text-xs leading-5 text-muted-foreground">
            {l("Includes sessions still syncing.", "بيشمل الجلسات اللي لسه بتتزامن.")}
          </p>
        )
      )}
    </section>
  );
}

function WeeklyTarget({
  minutes,
  target,
  onTarget,
  syncing,
}: {
  minutes: number;
  target: number;
  onTarget: (minutes: number) => void;
  syncing: boolean;
}) {
  const { l } = useI18n();
  const done = minutes >= target;
  return (
    <div className="space-y-2 border-t border-border pt-4" data-cardio-target>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {l("Weekly cardio target", "هدف الكارديو الأسبوعي")}
        </h3>
        <p className="text-sm tabular-nums">
          <bdi>
            {minutes} / {target}
          </bdi>{" "}
          {l("min this week", "دقيقة الأسبوع ده")}
        </p>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-background"
        role="progressbar"
        aria-label={l("Weekly cardio target progress", "تقدم هدف الكارديو الأسبوعي")}
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(minutes, target)}
      >
        <div
          className="h-full rounded-full bg-gold transition-[width] duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${Math.min(100, Math.round((minutes / target) * 100))}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground" role="status">
        {done
          ? l("Target reached this week.", "وصلت لهدف الأسبوع.")
          : l(
              `${target - minutes} min to go. Weeks run Monday to Sunday.`,
              `فاضل ${target - minutes} دقيقة. الأسبوع من الاتنين للحد.`,
            )}
        {syncing && l(" Includes sessions still syncing.", " بيشمل جلسات لسه بتتزامن.")}
      </p>
      <label className="block max-w-xs text-sm">
        {l("Minutes per week", "دقايق في الأسبوع")}
        <NativeSelect
          className="mt-1"
          value={String(target)}
          onChange={(e) => onTarget(Number(e.target.value))}
        >
          {CARDIO_TARGETS.map((m) => (
            <option key={m} value={m}>
              {m} {l("min", "دقيقة")}
            </option>
          ))}
        </NativeSelect>
      </label>
      <p className="text-xs leading-5 text-muted-foreground">
        {l(
          "150 minutes of moderate activity a week is the WHO baseline for adults. General guidance, not medical advice.",
          "150 دقيقة نشاط متوسط في الأسبوع هي أقل حاجة بتنصح بيها منظمة الصحة العالمية للكبار. ده إرشاد عام، مش نصيحة طبية.",
        )}
      </p>
    </div>
  );
}
