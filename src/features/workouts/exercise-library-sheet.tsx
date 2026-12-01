import { ExerciseDiscovery } from "@/features/exercises/exercise-discovery";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { ExerciseGuidance } from "@/features/exercises/exercise-guidance";
import { useI18n } from "@/lib/i18n";

/** The exercise library as a sheet, for adding exercises or swapping the active one. */
export function ExerciseLibrarySheet({
  mode,
  onClose,
  member,
  exercises,
  preferred,
  disabled,
  onConfirm,
}: {
  mode: "add" | "swap" | null;
  onClose: () => void;
  member: string;
  exercises: ExerciseGuidance[];
  preferred: string[];
  disabled: boolean;
  onConfirm: (ids: string[]) => void | Promise<void>;
}) {
  const { l } = useI18n();
  return (
    <Sheet
      open={!!mode}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="h-[90dvh] max-h-[90dvh] overflow-hidden rounded-t-2xl p-4"
      >
        <div className="mx-auto flex h-full min-h-0 max-w-2xl flex-col">
          <SheetTitle className="shrink-0 pe-10 font-heading text-2xl font-bold">
            {mode === "swap"
              ? l("Swap exercise", "استبدال التمرين")
              : l("Add exercise", "إضافة تمرين")}
          </SheetTitle>
          <SheetDescription>
            {mode === "add"
              ? l(
                  "Choose exercises, then review and add your selection.",
                  "اختر التمارين، ثم راجعها وأضفها إلى جلستك.",
                )
              : l(
                  "Choose a replacement. Previously logged sets stay unchanged.",
                  "اختر تمريناً بديلاً. تبقى المجموعات السابقة دون تغيير.",
                )}
          </SheetDescription>
          <ExerciseDiscovery
            member={member}
            fill
            exercises={exercises}
            preferred={preferred}
            disabled={disabled}
            onChoose={(id) => onConfirm([id])}
            onChooseMany={mode === "add" ? onConfirm : undefined}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
