import { MemberSections } from "@/components/member-sections";
import { pageSection } from "@/lib/member-sections";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  readRedemptionIntents,
  reserveRedemptionIntent,
  repriceRedemptionIntent,
  sendRedemptionIntent,
  type RedemptionIntent,
} from "@/lib/redemption-intents";
import { watchMemberState } from "@/lib/member-store";
import { setRewardsNew } from "@/lib/celebrate";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { VanguardRoadmap } from "@/components/vanguard-roadmap";
import { XpGuide } from "@/components/xp-guide";
import { useFeedReactions } from "@/features/social/use-feed-reactions";
import { loadPvActivity } from "@/features/rewards/load-pv-activity";
import { ShareAchievement } from "@/components/share-achievement";
import { useSinceLastVisit } from "@/hooks/use-since-last-visit";
import { celebrationMoves } from "@/lib/celebrate";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { RewardSummary } from "@/features/rewards/reward-summary";
import { BadgesPanel } from "@/features/rewards/badges-panel";
import { useI18n } from "@/lib/i18n";
import { useGamification } from "@/hooks/use-gamification";
import { useMe } from "@/hooks/use-me";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { RewardRequestSheet, type RewardPurchase } from "@/features/rewards/reward-request-sheet";
import { RewardShop } from "@/features/rewards/reward-shop";
import { noRewardFilters } from "@/features/rewards/reward-status";
import { PvTasksPanel } from "@/features/rewards/pv-tasks-panel";
import { usePvClaims } from "@/features/rewards/use-pv-claims";
import { PvActivityHistory } from "@/features/rewards/pv-activity-history";
import { RewardsCommunity } from "@/features/rewards/rewards-community";

export const Route = createFileRoute("/_authenticated/_shell/rewards")({
  head: () => ({
    meta: [
      { title: "Rewards — Prime Fitness" },
      { name: "description", content: "Your XP, level, rank and PV Points in Prime Fitness." },
      { property: "og:title", content: "Rewards — Prime Fitness" },
      {
        property: "og:description",
        content: "Your XP, level, rank and PV Points in Prime Fitness.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
  validateSearch: (
    raw: Record<string, unknown>,
  ): {
    section?: "journey" | "shop" | "community" | "activity" | undefined;
    community?: "feed" | "pods" | "friends" | "challenges" | "leaderboard" | undefined;
  } => ({
    section: pageSection(raw["section"], ["journey", "shop", "community", "activity"], "journey"),
    community: pageSection(
      raw["community"],
      ["feed", "pods", "friends", "challenges", "leaderboard"],
      "pods",
    ),
  }),
});

function Page() {
  const { user } = Route.useRouteContext();
  const search = Route.useSearch(),
    navigate = Route.useNavigate(),
    section = search.section ?? "journey";
  const community = search.community ?? "pods";

  const [shopFilters, setShopFilters] = useState(noRewardFilters);
  const { t, l, locale } = useI18n();
  const qc = useQueryClient();
  const { data: g } = useGamification(user.id);
  const { data: features } = useTrainingFeatures(user.id);
  const claims = usePvClaims(user.id);
  const [storedIntents, setIntents] = useState<RedemptionIntent[]>([]),
    [intentOwner, setIntentOwner] = useState(""),
    [redemptionError, setRedemptionError] = useState(""),
    [redeeming, setRedeeming] = useState(false);
  const redemptionLock = useRef(false);
  const [purchase, setPurchase] = useState<RewardPurchase | null>(null);
  const intentsReady = intentOwner === user.id;
  useEffect(() => setRewardsNew(user.id, false), [user.id]);
  const intents = intentsReady ? storedIntents : [];
  const reactions = useFeedReactions(user.id);
  const onFeed = section === "community" && community === "feed";
  const { markSeen } = reactions;
  useEffect(() => {
    if (onFeed) markSeen();
  }, [onFeed, markSeen]);
  const reactionBadge = {
    count: onFeed ? 0 : reactions.unseen,
    description: l(
      `${reactions.unseen} new ${reactions.unseen === 1 ? "reaction" : "reactions"}`,
      // Arabic counted noun: 1 مفرد، 2 مثنى، 3–10 جمع، 11+ تمييز مفرد.
      `${reactions.unseen} ${reactions.unseen === 1 ? "تفاعل جديد" : reactions.unseen === 2 ? "تفاعلان جديدان" : reactions.unseen <= 10 ? "تفاعلات جديدة" : "تفاعلاً جديداً"}`,
    ),
  };
  useEffect(() => {
    let alive = true;
    const read = () =>
      void readRedemptionIntents(user.id)
        .then((rows) => {
          if (alive) {
            setIntents(rows);
            setIntentOwner(user.id);
          }
        })
        .catch(() => {
          if (alive)
            setRedemptionError(
              locale === "ar"
                ? "تعذر الحفظ على هذا الهاتف، لذلك لم يُرسل طلب المكافأة. حاول مرة أخرى."
                : "This phone couldn't save it, so no reward request was sent. Try again.",
            );
        });
    read();
    const stop = watchMemberState(read);
    return () => {
      alive = false;
      stop();
    };
  }, [user.id, locale]);

  const {
    data,
    error: rewardsError,
    isPending: rewardsPending,
    refetch: retryRewards,
  } = useQuery({
    queryKey: ["pv", user.id, section],
    enabled: section === "shop" || section === "activity",
    queryFn: () => loadPvActivity(user.id),
  });

  const { data: me } = useMe(user.id);
  // Requests whose status changed since the last visit get a stamp (new ones: "Requested").
  const requestStamps = useSinceLastVisit(
    `pf-requests-${user.id}`,
    data?.reds.map((r) => [r.id, r.status]),
  );
  function reviewPurchase(rewardId: string) {
    if (redemptionLock.current || !intentsReady) return;
    const reward = data?.rewards.find((r) => r.id === rewardId),
      saved = intents.find((i) => i.reward_id === rewardId);
    if (!reward && !saved) return;
    setRedemptionError("");
    setPurchase({
      rewardId,
      cost: reward?.cost_pv ?? saved!.cost,
      title: reward ? title(reward) : saved!.title,
      retry: !!saved,
    });
  }
  async function redeem() {
    if (!purchase) return;
    const rewardId = purchase.rewardId;
    if (redemptionLock.current || !intentsReady) return;
    const reward = data?.rewards.find((r) => r.id === rewardId);
    const saved = intents.find((i) => i.reward_id === rewardId);
    if (!saved && (!reward || !reward.active || reward.stock === 0 || !g || g.pv < purchase.cost))
      return;
    if (reward && purchase.cost !== reward.cost_pv) {
      setPurchase({ ...purchase, cost: reward.cost_pv });
      setRedemptionError(
        l(
          "The price changed. Review the updated cost and confirm again.",
          "تغيّر السعر. راجع التكلفة الجديدة وأكّد مجددًا.",
        ),
      );
      return;
    }
    redemptionLock.current = true;
    setRedeeming(true);
    setRedemptionError("");
    try {
      let intent =
        saved ??
        (await reserveRedemptionIntent(user.id, rewardId, reward!.cost_pv, title(reward!)));
      if (intent.cost !== purchase.cost) {
        await repriceRedemptionIntent(user.id, intent.id, purchase.cost);
        intent = { ...intent, cost: purchase.cost };
      }
      await sendRedemptionIntent(user.id, intent);
      setPurchase(null);
      toast.success(t("saved"));
    } catch (error) {
      setPurchase(null);
      setRedemptionError(
        `${l("Request not confirmed. Retry the saved request; do not start another purchase of this reward.", "لم يتأكد الطلب. أعد محاولة الطلب المحفوظ بدلاً من بدء شراء جديد لهذه المكافأة.")} ${(error as { message?: string }).message ?? ""}`,
      );
    } finally {
      redemptionLock.current = false;
      setRedeeming(false);
      void qc.invalidateQueries({ queryKey: ["pv", user.id] });
      void qc.invalidateQueries({ queryKey: ["gamification", user.id] });
    }
  }
  const title = (x: { title_en: string; title_ar: string | null } | null) =>
    (x && ((locale === "ar" && x.title_ar) || x.title_en)) || "";

  return (
    <>
      <PageHeader title={t("rewards")} />
      <RewardSummary
        data={g}
        compact={section !== "journey"}
        action={
          g && (
            <ShareAchievement
              name={me?.profile?.display_name || t("member")}
              title={`${t("level")} ${g.level}`}
              detail={locale === "ar" ? g.rank.ar : g.rank.key}
              rank={g.rank.key}
            />
          )
        }
      />
      <RewardRequestSheet
        purchase={purchase}
        balance={g?.pv}
        redeeming={redeeming}
        intentsReady={intentsReady}
        error={redemptionError}
        onOpenChange={(open) => {
          if (!open && !redemptionLock.current) setPurchase(null);
        }}
        onCancel={() => setPurchase(null)}
        onConfirm={() => void redeem()}
      />
      {(section === "shop" || section === "activity") && rewardsPending && (
        <p role="status">{l("Loading rewards…", "جارٍ تحميل المكافآت…")}</p>
      )}
      {(section === "shop" || section === "activity") && rewardsError && (
        <p role="alert">
          {l("Could not load rewards.", "تعذر تحميل المكافآت.")}
          <Button variant="outline" onClick={() => void retryRewards()}>
            {l("Retry rewards", "إعادة المحاولة")}
          </Button>
        </p>
      )}
      <MemberSections
        label={l("Rewards sections", "أقسام المكافآت")}
        value={section}
        items={[
          ["journey", l("Journey", "الرحلة")],
          ["shop", t("shop")],
          ["community", l("Community", "المجتمع")],
          ["activity", l("Earn PV", "اكسب PV")],
        ]}
        badges={{ community: reactionBadge }}
        onSelect={(next) => {
          const order = ["journey", "shop", "community", "activity"];
          const forward = order.indexOf(next) > order.indexOf(section);
          void navigate({
            search: { section: next === "journey" ? undefined : next },
            viewTransition: celebrationMoves()
              ? { types: [forward ? "rewards-forward" : "rewards-back"] }
              : false,
          });
        }}
      />
      <div className="rewards-panel">
        {redemptionError && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {redemptionError}
          </p>
        )}
        {intents.length > 0 && (
          <section
            className="mt-4 rounded-xl border border-gold/40 p-4"
            aria-label={l("Unconfirmed reward requests", "طلبات مكافآت غير مؤكدة")}
          >
            <h2 className="font-semibold">
              {l("Unconfirmed reward requests", "طلبات مكافآت غير مؤكدة")}
            </h2>
            <p className="my-2 text-sm">
              {l(
                "These requests survive refresh. Checking/retrying uses the same request ID and cannot debit it twice.",
                "تبقى هذه الطلبات بعد تحديث الصفحة. إعادة المحاولة تستخدم نفس رقم الطلب ولا تخصم النقاط مرتين.",
              )}
            </p>
            {intents.map((i) => (
              <div key={i.id} className="mt-2 flex flex-wrap items-center gap-2">
                <span>
                  {i.title} · {i.cost} PV
                </span>
                <Button
                  disabled={redeeming}
                  variant="outline"
                  onClick={() => reviewPurchase(i.reward_id)}
                >
                  {l("Check / retry request", "تحقق / أعد محاولة الطلب")}
                </Button>
              </div>
            ))}
          </section>
        )}
        {section === "journey" && (
          <>
            {g && <VanguardRoadmap level={g.level} xp={g.xp} />}
            <details className="mt-4 rounded-lg bg-card px-4">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
                {l("XP earning rules", "قواعد كسب نقاط الخبرة")}
              </summary>
              <div className="pb-4">
                <XpGuide />
              </div>
            </details>
          </>
        )}
        {section === "community" && (
          <RewardsCommunity
            userId={user.id}
            community={community}
            social={features?.social}
            feedBadge={reactionBadge}
            onSelect={(community) =>
              void navigate({
                search: {
                  section: "community",
                  community: community === "pods" ? undefined : community,
                },
              })
            }
          />
        )}
        {section === "activity" && <PvTasksPanel claims={claims} data={data} title={title} />}
        {section === "journey" && <BadgesPanel userId={user.id} />}
        {section === "shop" && (
          <RewardShop
            stamped={requestStamps.changed}
            filters={shopFilters}
            setFilters={setShopFilters}
            data={data}
            gamification={g}
            intents={intents}
            intentsReady={intentsReady}
            redeeming={redeeming}
            title={title}
            onReview={reviewPurchase}
          />
        )}
        {section === "activity" && <PvActivityHistory data={data} gamification={g} title={title} />}
      </div>
    </>
  );
}
