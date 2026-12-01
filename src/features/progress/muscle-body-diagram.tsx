import Body from "react-muscle-highlighter";
import { MUSCLES, type Muscle } from "@/features/progress/muscle-volume";
import { muscleBodyData, surfaces } from "@/features/progress/muscle-body-data";

export function MuscleBodyDiagram({
  sets,
  selected,
  onSelect,
  locale,
}: {
  sets: Partial<Record<Muscle, number>>;
  selected: Muscle;
  onSelect: (muscle: Muscle) => void;
  locale: string;
}) {
  const ar = locale === "ar";
  const data = muscleBodyData(sets, selected);
  return (
    <div className="mx-auto my-4 w-full max-w-md">
      <div className="grid grid-cols-2 gap-3" dir="ltr">
        {(["front", "back"] as const).map((side) => (
          <figure
            key={side}
            className="min-w-0 rounded-xl border border-border bg-background/40 p-2"
          >
            <figcaption className="min-h-16 text-center" dir={ar ? "rtl" : "ltr"}>
              <p className="text-sm font-semibold">
                {side === "front"
                  ? ar
                    ? "الواجهة الأمامية"
                    : "Front view"
                  : ar
                    ? "الواجهة الخلفية"
                    : "Back view"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {side === "front"
                  ? ar
                    ? "الصدر · الجذع · الأفخاذ الأمامية"
                    : "Chest · Core · Quads"
                  : ar
                    ? "الظهر · الأرداف · الأفخاذ الخلفية"
                    : "Back · Glutes · Hamstrings"}
              </p>
            </figcaption>
            {/* Equivalent labeled keyboard controls and live totals follow the diagram. */}
            <div
              aria-hidden="true"
              className="muscle-diagram mx-auto mt-2 max-w-[200px] [&_svg]:h-auto [&_svg]:w-full"
            >
              <Body
                side={side}
                data={data}
                border="#61748D"
                defaultFill="#1B293D"
                defaultStroke="#61748D"
                defaultStrokeWidth={1.5}
                onBodyPartPress={(part) => {
                  const muscle = MUSCLES.find((m) => part.slug && surfaces[m].includes(part.slug));
                  if (muscle) onSelect(muscle);
                }}
              />
            </div>
          </figure>
        ))}
      </div>
      <p className="mt-3 text-center text-xs text-muted-foreground">
        {ar
          ? "اضغط على عضلة أو استخدم الأزرار أدناه. الذهبي = مجموعات مسجلة أكثر؛ الإطار الفاتح = العضلة المحددة."
          : "Tap a muscle or use the buttons below. Gold = more logged sets; light outline = selected muscle."}
      </p>
    </div>
  );
}
