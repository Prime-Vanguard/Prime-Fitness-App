import { arabicDays } from "@/features/rewards/streaks";
import { friendlyDay } from "@/lib/dates";
import { displayWeight, formatMeasure, weightUnit, type Units } from "@/lib/units";
import type { WorkoutCompletion } from "@/features/workouts/workout-completion";

export type ShareFormat = "story" | "square";

/** At most this many exercises fit on a card; the rest become "+N more". */
export const CARD_EXERCISES = 3;

/**
 * The text a workout card shows. Only workout facts: never body weight, photos,
 * email or health notes.
 */
export function workoutShareContent(
  receipt: WorkoutCompletion,
  {
    locale,
    units,
    newBest = new Set(),
    activityDate,
  }: {
    locale: "en" | "ar";
    units: Units;
    newBest?: Set<string>;
    /** Imports with only a date: their timestamps are placeholders, so no duration. */
    activityDate?: string | null | undefined;
  },
) {
  const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
  const minutes = Math.round(receipt.durationSeconds / 60);
  const hours = Math.floor(minutes / 60);
  const duration =
    hours > 0
      ? l(`${hours} h ${minutes % 60} min`, `${hours} س ${minutes % 60} د`)
      : l(`${minutes} min`, `${minutes} دقيقة`);
  const weight = (kg: number) => `${formatMeasure(displayWeight(kg, units))} ${weightUnit(units)}`;
  const top = receipt.topSets ?? [];
  return {
    title: receipt.title || l("Workout", "تمرين"),
    // An absolute date ("Today" is wrong once the image is passed on), so no real "today".
    date: friendlyDay(activityDate || receipt.finishedAt, locale, "1970-01-01"),
    // Only numbers that mean something: no made-up duration, no "0 kg" for bodyweight work.
    stats: [
      !activityDate && { label: l("Duration", "المدة"), value: duration },
      receipt.volumeKg > 0
        ? { label: l("Volume", "الحجم"), value: weight(Math.round(receipt.volumeKg)), ltr: true }
        : receipt.holdSeconds > 0 && {
            label: l("Hold", "الثبات"),
            value: l(`${receipt.holdSeconds} s`, `${receipt.holdSeconds} ث`),
          },
      { label: l("Working sets", "مجموعات العمل"), value: String(receipt.workingSets) },
    ].filter((stat): stat is { label: string; value: string; ltr?: boolean } => !!stat),
    exercises: top.slice(0, CARD_EXERCISES).map((set) => ({
      name: (locale === "ar" && set.nameAr) || set.name || l("Exercise", "تمرين"),
      best: `${weight(set.weightKg)} × ${set.reps}`,
      newBest: newBest.has(set.exerciseId),
    })),
    more: Math.max(0, top.length - CARD_EXERCISES),
  };
}

/** The streak under the rank on a fresh card; none for a broken or unknown streak. */
export function shareStreakLine(streak: number | null | undefined, locale: "en" | "ar") {
  if (!streak || streak < 1) return null;
  return locale === "ar" ? `التتابع: ${streak} ${arabicDays(streak)}` : `${streak}-day streak`;
}
