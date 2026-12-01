import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { Button } from "@/components/ui/button";
import { loadControls, Controls } from "@/features/coach/coach-training-data";
import { Editor } from "@/features/coach/coach-policy-editor";

export function CoachTrainingTools({ memberId, userId }: { memberId: string; userId: string }) {
  const { data: features } = useTrainingFeatures(userId),
    { locale, l } = useI18n();
  const query = useQuery({
    queryKey: ["coach-training", userId, memberId],
    enabled: !!features?.progression || !!features?.scheduling,
    queryFn: () => loadControls(memberId),
  });
  const [retained, setRetained] = useState<Controls | null>(null);
  useEffect(() => {
    if (query.data) setRetained(query.data);
  }, [query.data]);
  const current = query.data ?? retained;
  if (!features?.progression && !features?.scheduling) return null;
  if (query.isPending)
    return <p role="status">{l("Loading coaching controls…", "جارٍ تحميل إعدادات التدريب…")}</p>;
  if (!current)
    return (
      <section className="mt-5 rounded-xl border p-4">
        {query.error ? (
          <p role="alert">
            {l("Could not load coaching controls.", "تعذر تحميل إعدادات التدريب.")}
            <Button variant="outline" onClick={() => void query.refetch()}>
              {l("Retry coaching controls", "إعادة المحاولة")}
            </Button>
          </p>
        ) : (
          <p>
            {l("No active program is assigned to this member.", "لا يوجد برنامج نشط لهذا العضو.")}
          </p>
        )}
      </section>
    );
  return (
    <Editor
      data={current}
      inactive={!query.data && query.isSuccess}
      refetch={async () => {
        const result = await query.refetch();
        if (result.error) throw result.error;
        if (!result.data) throw new Error("No active assignment is available.");
        return result.data;
      }}
      scheduling={!!features.scheduling}
      progression={!!features.progression}
      member={memberId}
      actor={userId}
    />
  );
}
