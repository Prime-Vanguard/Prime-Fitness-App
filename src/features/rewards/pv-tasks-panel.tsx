import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import type { PvActivity } from "./load-pv-activity";
import type { usePvClaims } from "./use-pv-claims";

type Titled = { title_en: string; title_ar: string | null } | null;

/** Earn PV tab: active tasks, each with an optional note and a claim for staff review. */
export function PvTasksPanel({
  claims: { notes, setNotes, photos, setPhotos, claiming, claimOpen, setClaimOpen, claim },
  data,
  title,
}: {
  claims: ReturnType<typeof usePvClaims>;
  data: PvActivity | undefined;
  title: (x: Titled) => string;
}) {
  const { t, l } = useI18n();
  return (
    <section className="mt-6 rounded-xl border border-border bg-card p-5">
      <h2 className="font-display text-lg font-bold">{t("tasks")}</h2>
      {data?.tasks.length === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">{t("noTasks")}</p>
      )}
      <ul className="mt-3 space-y-3">
        {data?.tasks.map((x) => (
          <li key={x.id} className="rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">{title(x)}</p>
              <span className="text-sm font-semibold tabular-nums text-gold">+{x.points} PV</span>
            </div>
            {x.description && (
              <p dir="auto" className="mt-1 text-xs text-muted-foreground">
                {x.description}
              </p>
            )}
            {data?.pending.has(x.id) ? (
              <p className="mt-3 text-sm text-muted-foreground" role="status">
                {l("Claim under review", "الطلب قيد المراجعة")}
              </p>
            ) : claimOpen === x.id ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <Input
                  autoFocus
                  aria-label={t("claimNote")}
                  placeholder={t("claimNote")}
                  value={notes[x.id] ?? ""}
                  maxLength={500}
                  onChange={(e) => setNotes({ ...notes, [x.id]: e.target.value })}
                />
                <label className="w-full text-sm">
                  {l("Photo proof (optional)", "صورة إثبات (اختياري)")}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                    className="mt-1 block w-full text-sm file:me-3 file:min-h-11 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:text-foreground"
                    onChange={(e) => setPhotos({ ...photos, [x.id]: e.target.files?.[0] ?? null })}
                  />
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {l(
                      "Only you and the admins can see it. It is deleted about 30 days after the decision.",
                      "إنت والأدمن بس اللي تقدروا تشوفوها. بتتمسح بعد حوالي 30 يوم من القرار.",
                    )}
                  </span>
                </label>
                <Button disabled={!!claiming} onClick={() => claim(x.id)}>
                  {t("claim")}
                </Button>
                <Button variant="ghost" onClick={() => setClaimOpen(null)}>
                  {l("Cancel", "إلغاء")}
                </Button>
              </div>
            ) : (
              <Button variant="outline" className="mt-3" onClick={() => setClaimOpen(x.id)}>
                {l("Claim PV", "اطلب النقاط")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
