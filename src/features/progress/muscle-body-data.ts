import type { ExtendedBodyPart, Slug } from "react-muscle-highlighter";
import { MUSCLES, type Muscle } from "@/features/progress/muscle-volume";

// These surfaces visualize aggregate groups, not separately measured muscle volumes.
export const surfaces: Record<Muscle, Slug[]> = {
  chest: ["chest"],
  back: ["upper-back", "lower-back", "trapezius"],
  shoulders: ["deltoids"],
  biceps: ["biceps"],
  triceps: ["triceps"],
  core: ["abs", "obliques"],
  quads: ["quadriceps"],
  hamstrings: ["hamstring"],
  glutes: ["gluteal"],
  calves: ["calves"],
};

/** Gold by share of logged sets; the selected muscle gets a light outline. */
export function muscleBodyData(
  sets: Partial<Record<Muscle, number>>,
  selected?: Muscle,
): ExtendedBodyPart[] {
  const max = Math.max(1, ...MUSCLES.map((m) => sets[m] ?? 0));
  return MUSCLES.flatMap((muscle) =>
    surfaces[muscle].map((slug) => ({
      slug,
      color:
        (sets[muscle] ?? 0)
          ? `rgba(212,175,55,${0.3 + ((sets[muscle] ?? 0) / max) * 0.7})`
          : "#2C3E55",
      styles: {
        stroke: selected === muscle ? "#F1F5F9" : "#61748D",
        strokeWidth: selected === muscle ? 4 : 1.5,
      },
    })),
  );
}
