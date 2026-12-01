import { useState } from "react";
import { addDays } from "@/lib/dates";
import { readDevice, writeDevice } from "@/features/offline/device-storage";
import type { CardioRecord } from "./model";

// 150 minutes of moderate activity a week is the WHO baseline for adults.
export const CARDIO_TARGETS = [60, 90, 120, 150, 180, 240, 300] as const;
export const DEFAULT_CARDIO_TARGET = 150;
const key = (userId: string) => `pf-cardio-target-${userId}`;

/**
 * A member's weekly cardio minutes target.
 * ponytail: stored on this device, like the water goal; move it to the server if coaches need it.
 */
export function useCardioTarget(userId: string) {
  const [, redraw] = useState(0);
  const saved = Number(readDevice(key(userId)));
  const target = (CARDIO_TARGETS as readonly number[]).includes(saved)
    ? saved
    : DEFAULT_CARDIO_TARGET;
  const save = (minutes: number) => {
    writeDevice(key(userId), String(minutes));
    redraw((n) => n + 1);
  };
  return [target, save] as const;
}

/** Monday of the Cairo week that holds `day` (a YYYY-MM-DD activity day). */
export function weekStart(day: string) {
  return addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
}

/** Minutes this week (Monday to today); HIIT counts work time only, as challenges and XP do. */
export function weekMinutes(records: CardioRecord[], today: string) {
  const from = weekStart(today);
  const seconds = records
    .filter((r) => r.log_date >= from && r.log_date <= today)
    .reduce(
      (sum, r) =>
        sum +
        (r.activity === "hiit" && r.intervals
          ? r.intervals.work * r.intervals.rounds
          : r.duration_seconds),
      0,
    );
  return Math.floor(seconds / 60);
}
