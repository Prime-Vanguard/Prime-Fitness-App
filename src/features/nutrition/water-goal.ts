import { useState } from "react";
import { readDevice, removeDevice, writeDevice } from "@/features/offline/device-storage";

export const WATER_GOALS = [1500, 2000, 2500, 3000, 3500, 4000] as const;
const key = (userId: string) => `pf-water-goal-${userId}`;

/**
 * A member's own daily water goal, used only while their coach hasn't set one.
 * ponytail: stored on this device; move to the server if members ask for it on every device.
 */
export function useWaterGoal(userId: string) {
  const [, redraw] = useState(0);
  // Read on every render so a different signed-in member never sees the last one's goal.
  const saved = Number(readDevice(key(userId)));
  const goal = (WATER_GOALS as readonly number[]).includes(saved) ? saved : null;
  const save = (ml: number | null) => {
    if (ml) writeDevice(key(userId), String(ml));
    else removeDevice(key(userId));
    redraw((n) => n + 1);
  };
  return [goal, save] as const;
}
