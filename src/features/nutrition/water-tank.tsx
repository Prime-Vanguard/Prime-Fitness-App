import { useI18n } from "@/lib/i18n";
import { NativeSelect } from "@/components/ui/native-select";
import { WATER_GOALS } from "@/features/nutrition/water-goal";

export function WaterTank({
  value,
  target,
  pulse,
  inline = false,
  ownGoal,
  onOwnGoal,
}: {
  value: number;
  /** The coach's target, which always wins; null once loaded without one, undefined until known. */
  target: number | null | undefined;
  pulse: number;
  inline?: boolean;
  ownGoal?: number | null;
  onOwnGoal?: (ml: number | null) => void;
}) {
  const { t, l } = useI18n();
  const coachTarget = target;
  // The member's goal applies only once targets loaded and the coach set none.
  target = coachTarget === null ? ownGoal : coachTarget;
  const pct = Math.min(100, Math.max(0, (value / (target || 2000)) * 100));
  if (inline)
    return (
      <div aria-live="polite" className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-heading text-base font-bold">{t("water")}</h2>
          <p className="text-sm font-semibold tabular-nums">
            <bdi>
              {value} {target ? `/ ${target}` : ""} {t("ml")}
            </bdi>
          </p>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
          <div
            key={pulse}
            className="relative h-full overflow-hidden rounded-full bg-sky-200 transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          >
            <div className="water-wave absolute -top-2 h-4 w-[200%] rounded-[45%] bg-sky-300/50" />
          </div>
        </div>
        {coachTarget === null && onOwnGoal && (
          <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {l("Daily water goal", "هدف المياه اليومي")}
            <NativeSelect
              className="h-9 w-auto"
              value={ownGoal ?? ""}
              onChange={(e) => onOwnGoal(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">
                {l("No goal (bar shows 2 L)", "مفيش هدف (الشريط بيعرض 2 لتر)")}
              </option>
              {WATER_GOALS.map((ml) => (
                <option key={ml} value={ml}>
                  {ml} {t("ml")}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
      </div>
    );
  return (
    <div
      className="flex flex-col items-center rounded-xl border border-border bg-card p-3"
      aria-live="polite"
    >
      <div
        key={pulse}
        className="water-tank relative h-16 w-14 overflow-hidden rounded-b-2xl rounded-t-lg border-2 border-sky-400/50"
        aria-hidden="true"
      >
        <div
          className="water-fill absolute inset-x-0 bottom-0 bg-sky-500/50 transition-[height] duration-700"
          style={{ height: `${pct}%` }}
        >
          <div className="water-wave absolute -top-2 h-4 w-[200%] rounded-[45%] bg-sky-300/50" />
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{t("water")}</p>
      <p className="text-sm font-semibold tabular-nums">
        {value}
        {target ? ` / ${target}` : ""} {t("ml")}
      </p>
      {!target && (
        <span className="text-[10px] text-muted-foreground">
          {l("Visual scale: 2 L", "مقياس بصري: 2 لتر")}
        </span>
      )}
    </div>
  );
}
