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
  // The latest choice also lives in state, so it holds for this visit if the device can't store it.
  const [picked, setPicked] = useState<{ userId: string; minutes: number } | null>(null);
  const saved = picked?.userId === userId ? picked.minutes : Number(readDevice(key(userId)));
  const target = (CARDIO_TARGETS as readonly number[]).includes(saved)
    ? saved
    : DEFAULT_CARDIO_TARGET;
  const save = (minutes: number) => {
    writeDevice(key(userId), String(minutes));
    setPicked({ userId, minutes });
  };
  return [target, save] as const;
}

/** Seconds that count as cardio: HIIT counts work time only, as challenges and XP do. */
export const activeSeconds = (r: CardioRecord) =>
  r.activity === "hiit" && r.intervals ? r.intervals.work * r.intervals.rounds : r.duration_seconds;

/** Monday of the Cairo week that holds `day` (a YYYY-MM-DD activity day). */
export function weekStart(day: string) {
  return addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
}

/** Minutes this week, Monday to today. */
export function weekMinutes(records: CardioRecord[], today: string) {
  const from = weekStart(today);
  const seconds = records
    .filter((r) => r.log_date >= from && r.log_date <= today)
    .reduce((sum, r) => sum + activeSeconds(r), 0);
  return Math.floor(seconds / 60);
}
