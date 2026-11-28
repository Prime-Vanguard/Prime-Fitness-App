import { ChevronDown } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function ProgressMetrics({
  data,
}: {
  data: { workouts: number; weekly: number; sets: number } | undefined;
}) {
  const { t, locale } = useI18n();
  const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
  return (
    <>
      <dl className="surface-card mt-4 grid grid-cols-3 p-4" data-stitch-progress-metrics>
        {[
          { label: t("thisWeek"), value: data?.weekly },
          { label: t("totalWorkouts"), value: data?.workouts },
          { label: l("Logged set entries", "سجلات المجموعات"), value: data?.sets },
        ].map(({ label, value }) => (
          <div
            key={label}
            className="flex min-w-0 flex-col border-s border-border px-2 first:border-s-0 sm:px-3 first:ps-0 last:pe-0"
          >
            <dt className="mt-1 text-xs text-muted-foreground">{label}</dt>
            <dd className="order-first font-heading text-lg font-bold tabular-nums sm:text-2xl">
              {value?.toLocaleString(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB") ?? "—"}
            </dd>
          </div>
        ))}
      </dl>
      {/* Scope notes stay one tap away; these counts are not adherence or volume figures. */}
      <details className="mt-2 text-xs text-muted-foreground" data-progress-metrics-scope>
        <summary className="disclosure-trigger flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <ChevronDown aria-hidden className="disclosure-chevron size-4 shrink-0" />
          {l("What these count", "الأرقام دي بتحسب إيه")}
        </summary>
        <ul className="list-disc space-y-1 ps-5">
          <li>
            {l("This week: since Monday, Cairo time.", "الأسبوع ده: من الاثنين بتوقيت القاهرة.")}
          </li>
          <li>
            {l(
              "Workouts: completed history, including imports.",
              "التمارين: السجل المكتمل، بما فيه المستورد.",
            )}
          </li>
          <li>
            {l(
              "Set entries: each side or drop segment is a separate entry.",
              "سجلات المجموعات: كل جهة أو جزء تنازلي سجل منفصل.",
            )}
          </li>
        </ul>
      </details>
    </>
  );
}
