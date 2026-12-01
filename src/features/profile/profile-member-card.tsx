import { useRef } from "react";
import { Camera, ChevronDown } from "lucide-react";
import { RankCrest } from "@/features/rewards/rank-crest";
import { Button } from "@/components/ui/button";
import type { useGamification } from "@/hooks/use-gamification";
import type { useMe } from "@/hooks/use-me";
import { useI18n } from "@/lib/i18n";

type Me = NonNullable<ReturnType<typeof useMe>["data"]>;

/** Compact identity card; the photo pickers hand the chosen file to the crop dialog. */
export function ProfileMemberCard({
  className,
  busy,
  name,
  avatarUrl,
  profile: p,
  roles,
  gamification: g,
  stats,
  joined,
  onPhoto,
}: {
  className: string;
  busy: boolean;
  name: string;
  avatarUrl: string | null | undefined;
  profile: Me["profile"] | undefined;
  roles: Me["roles"] | undefined;
  gamification: ReturnType<typeof useGamification>["data"];
  stats: { workouts: number; badges: number } | undefined;
  joined: string;
  onPhoto: (file: File | null) => void;
}) {
  const { t, l, locale } = useI18n();
  const ar = locale === "ar";
  const fileRef = useRef<HTMLInputElement>(null);
  const avatarCamera = useRef<HTMLInputElement>(null);
  return (
    <div className={className}>
      {/* Compact identity follows the reference; optional photo/activity controls
          remain mounted in a native disclosure, preserving upload and crop ownership. */}
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="relative size-16 shrink-0 overflow-hidden rounded-xl border border-gold/60 bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          aria-label={l("Change photo", "تغيير الصورة")}
        >
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="size-full object-cover" />
          ) : (
            <span className="flex size-full items-center justify-center font-heading text-2xl text-gold">
              {(name || p?.email || "?").slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="absolute inset-x-0 bottom-0 flex justify-center bg-background/80 py-1">
            <Camera aria-hidden className="size-3.5" />
          </span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          aria-label={l("Choose profile photo", "اختر صورة الملف الشخصي")}
          onChange={(e) => {
            onPhoto(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <input
          ref={avatarCamera}
          type="file"
          accept="image/*"
          capture="user"
          hidden
          aria-label={l("Take profile photo", "التقاط صورة الملف الشخصي")}
          onChange={(event) => {
            onPhoto(event.target.files?.[0] ?? null);
            event.target.value = "";
          }}
        />

        <div className="min-w-0 flex-1">
          <p className="break-words font-heading text-xl font-bold">{name || p?.email}</p>
          {g && (
            <p className="mt-1 text-sm text-gold">
              {ar ? g.rank.ar : g.rank.key} · {t("level")} {g.level}
            </p>
          )}
        </div>
        {g && <RankCrest rank={g.rank.key} size={40} />}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg bg-background p-3">
          <dt className="text-xs text-muted-foreground">
            {l("Membership access", "حالة العضوية")}
          </dt>
          <dd
            className={`mt-1 font-medium ${p?.access_active ? "text-success" : "text-muted-foreground"}`}
          >
            {p ? (p.access_active ? t("accessOn") : t("accessOff")) : "—"}
          </dd>
        </div>
        <div className="rounded-lg bg-background p-3">
          <dt className="text-xs text-muted-foreground">{l("Member since", "عضو منذ")}</dt>
          <dd className="mt-1 font-medium">{joined || "—"}</dd>
        </div>
      </dl>
      <details className="group mt-3 border-t border-border pt-1" data-profile-activity>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold [&::-webkit-details-marker]:hidden">
          {l("Photo, rank & activity", "الصورة والرتبة والنشاط")}
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="flex flex-wrap gap-2 pt-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {l("Gallery", "المعرض")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => avatarCamera.current?.click()}
          >
            <Camera aria-hidden className="size-4" />
            {l("Take photo", "التقاط صورة")}
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {roles?.map((role) => (
            <span key={role} className="rounded-full bg-muted px-2 py-1">
              {role}
            </span>
          ))}
        </div>
        {g && (
          <div className="mt-5">
            <div className="flex justify-between text-sm">
              <span className="text-gold">
                {ar ? g.rank.ar : g.rank.key} · {t("level")} {g.level}
              </span>
              <span className="text-muted-foreground">
                {g.xp} {t("xp")}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-gold" style={{ width: `${Math.round(g.pct * 100)}%` }} />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              {[
                [t("totalWorkouts"), stats?.workouts ?? "–"],
                [t("badges"), stats?.badges ?? "–"],
                [t("pvWallet"), g.pv],
              ].map(([label, v]) => (
                <div key={String(label)} className="min-w-0 rounded-lg bg-background p-3">
                  <p className="font-heading text-lg font-bold">{v}</p>
                  <p className="text-xs text-muted-foreground">{label}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </details>
    </div>
  );
}
