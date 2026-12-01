import { Gift } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { useGamification } from "@/hooks/use-gamification";
import { useI18n, type TKey } from "@/lib/i18n";
import { numberLocale } from "@/lib/number-locale";
import type { RedemptionIntent } from "@/features/rewards/redemption-intents";
import type { PvActivity } from "./load-pv-activity";
import { rewardImageUrl } from "./reward-image";
import { noRewardFilters, statusCls, type RewardFilters } from "./reward-status";

type Titled = { title_en: string; title_ar: string | null } | null;

/** Shop tab: searchable rewards, request buttons and the member's past requests. */
export function RewardShop({
  stamped,
  filters,
  setFilters,
  data,
  gamification: g,
  intents,
  intentsReady,
  redeeming,
  title,
  onReview,
}: {
  /** Request ids whose status changed since the last visit; the route keeps this per visit. */
  stamped: Map<string, unknown>;
  /** Kept by the route so the filters survive switching tabs. */
  filters: RewardFilters;
  setFilters: (filters: RewardFilters) => void;
  data: PvActivity | undefined;
  gamification: ReturnType<typeof useGamification>["data"];
  intents: RedemptionIntent[];
  intentsReady: boolean;
  redeeming: boolean;
  title: (x: Titled) => string;
  onReview: (rewardId: string) => void;
}) {
  const { t, l, locale } = useI18n();
  const { search: shopSearch, affordable, available } = filters;
  const setShopSearch = (search: string) => setFilters({ ...filters, search });
  const setAffordable = (affordable: boolean) => setFilters({ ...filters, affordable });
  const setAvailable = (available: boolean) => setFilters({ ...filters, available });
  const number = (n: number) => n.toLocaleString(numberLocale(locale));
  const filteredRewards = data?.rewards.filter(
    (r) =>
      (!shopSearch.trim() ||
        title(r).toLocaleLowerCase().includes(shopSearch.trim().toLocaleLowerCase())) &&
      (!affordable || (!!g && r.cost_pv <= g.pv)) &&
      (!available || r.stock === null || r.stock > 0),
  );

  return (
    <section className="mt-6 rounded-xl border border-gold/30 bg-card p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold">
        <Gift className="h-5 w-5 text-gold" />
        {t("shop")}
      </h2>
      {data?.rewards.length === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">{t("noRewards")}</p>
      )}
      {!!data?.rewards.length && (
        <div className="mt-4 space-y-2">
          <label className="block text-sm">
            {l("Find a reward", "البحث عن مكافأة")}
            <Input
              className="mt-1"
              value={shopSearch}
              onChange={(event) => setShopSearch(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-4">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox
                checked={affordable}
                disabled={!g}
                onCheckedChange={(v) => setAffordable(v === true)}
              />
              {l("Within my PV balance", "ضمن رصيدي من PV")}
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox checked={available} onCheckedChange={(v) => setAvailable(v === true)} />
              {l("In stock", "متاح")}
            </label>
          </div>
        </div>
      )}
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {filteredRewards?.map((r) => {
          const out = r.stock !== null && r.stock <= 0;
          const short = g ? r.cost_pv - g.pv : 0,
            poor = short > 0;
          return (
            <li
              key={r.id}
              className="flex min-w-0 flex-col justify-between gap-4 rounded-xl bg-background p-4"
            >
              <div>
                {r.image_path && (
                  // Decorative: the title right below names the reward.
                  <img
                    src={rewardImageUrl(r.image_path)}
                    alt=""
                    loading="lazy"
                    className="mb-3 aspect-[4/3] w-full rounded-lg object-cover"
                  />
                )}
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{title(r)}</p>
                  <bdi className="font-semibold tabular-nums text-gold">{number(r.cost_pv)} PV</bdi>
                </div>
                {r.description && (
                  <p dir="auto" className="mt-1 text-xs text-muted-foreground">
                    {r.description}
                  </p>
                )}
                {r.stock !== null && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {r.stock} {t("left")}
                  </p>
                )}
              </div>
              {poor && !out && !intents.some((i) => i.reward_id === r.id) ? (
                <Button asChild variant="secondary">
                  <Link to="/rewards" search={{ section: "activity" }}>
                    {l(`Earn ${number(short)} more PV`, `اكسب ${number(short)} PV كمان`)}
                  </Link>
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={
                    !g ||
                    redeeming ||
                    !intentsReady ||
                    intents.some((i) => i.reward_id === r.id) ||
                    out ||
                    poor
                  }
                  onClick={() => onReview(r.id)}
                >
                  {redeeming
                    ? "…"
                    : intents.some((i) => i.reward_id === r.id)
                      ? l("Request unconfirmed", "طلب غير مؤكد")
                      : out
                        ? t("outOfStock")
                        : poor
                          ? l(`${number(short)} PV more`, `تحتاج ${number(short)} PV أخرى`)
                          : t("redeem")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {data && filteredRewards?.length === 0 && data.rewards.length > 0 && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {l("No rewards match these filters.", "لا توجد مكافآت تطابق هذه الفلاتر.")}{" "}
          <Button variant="ghost" onClick={() => setFilters(noRewardFilters)}>
            {l("Clear reward filters", "مسح فلاتر المكافآت")}
          </Button>
        </p>
      )}
      {!!data?.reds.length && (
        <>
          <h3 className="mt-5 text-sm font-semibold">{t("myRedemptions")}</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {data.reds.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-background p-3"
              >
                <div>
                  <p>
                    {title(r.rewards)} ·{" "}
                    <span className="tabular-nums text-muted-foreground">
                      {number(r.cost_pv)} PV
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <time dateTime={r.created_at}>
                      {new Date(r.created_at).toLocaleDateString(l("en-GB", "ar-EG-u-nu-latn"), {
                        timeZone: "Africa/Cairo",
                      })}
                    </time>
                  </p>
                  {r.review_note && (
                    <p className="text-xs text-muted-foreground">{r.review_note}</p>
                  )}
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${stamped.has(r.id) ? "stamp-in" : ""} ${r.status === "fulfilled" ? statusCls["approved"] : (statusCls[r.status] ?? "")}`}
                >
                  {t(r.status as TKey)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
