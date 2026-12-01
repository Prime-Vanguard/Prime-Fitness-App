import { Check } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useI18n } from "@/lib/i18n";
import { workingCount, workoutSlots } from "@/features/workouts/workout-editor";
import type { WorkoutSet } from "@/features/workouts/workout-store";

/** The session's exercise list as a sheet: progress per slot and a jump to its card. */
export function ExerciseOverviewSheet({
  open,
  onOpenChange,
  slots,
  sets,
  current,
  name,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slots: ReturnType<typeof workoutSlots>;
  sets: WorkoutSet[];
  current: { id: string | undefined; key: string };
  name: (id: string, slot?: string) => string;
  onPick: (id: string, key: string) => void;
}) {
  const { l } = useI18n();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[80dvh] overflow-y-auto rounded-t-2xl p-4">
        <div className="mx-auto max-w-lg">
          <SheetTitle>{l("Exercises", "التمارين")}</SheetTitle>
          <SheetDescription className="sr-only">
            {l("Jump to an exercise in this workout.", "انتقل إلى تمرين في هذه الجلسة.")}
          </SheetDescription>
          <ol className="mt-3 space-y-1">
            {slots.map((slot, index) => {
              const count = workingCount(
                sets.filter(
                  (set) => set.exercise_id === slot.id && (set.slot_key ?? "") === slot.key,
                ),
              );
              const done = slot.sets > 0 && count >= slot.sets;
              const here = slot.id === current.id && slot.key === current.key;
              return (
                <li key={`${slot.key}:${slot.id}`}>
                  <button
                    aria-current={here || undefined}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-start text-sm ${here ? "bg-card font-semibold" : "hover:bg-card"}`}
                    onClick={() => {
                      onPick(slot.id, slot.key);
                      onOpenChange(false);
                      requestAnimationFrame(() =>
                        document
                          .querySelector(
                            `[data-exercise-slot="${CSS.escape(slot.key)}"][data-exercise-id="${CSS.escape(slot.id)}"]`,
                          )
                          ?.scrollIntoView({ block: "start" }),
                      );
                    }}
                  >
                    <span className="w-5 text-center text-xs text-muted-foreground">
                      {done ? <Check aria-hidden className="size-4 text-success" /> : index + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{name(slot.id, slot.key)}</span>
                    <bdi dir="ltr" className="text-xs tabular-nums text-muted-foreground">
                      {count}
                      {slot.sets ? ` / ${slot.sets}` : ""}
                    </bdi>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </SheetContent>
    </Sheet>
  );
}
