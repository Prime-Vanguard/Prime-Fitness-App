import { Button } from "@/components/ui/button";
import { MemberSections } from "@/components/member-sections";
import { PodCommunity } from "@/features/rewards/pod-community";
import { WorkoutFeed } from "@/features/social/feed";
import { SocialPanel } from "@/features/social/social-panel";
import { useI18n } from "@/lib/i18n";
import { LeaderboardPanel } from "./leaderboard-panel";

export type CommunityView = "feed" | "pods" | "friends" | "challenges" | "leaderboard";

/** Community tab: feed, Pods, friends, challenges and the leaderboard behind one switcher. */
export function RewardsCommunity({
  userId,
  community,
  social,
  feedBadge,
  onSelect,
}: {
  userId: string;
  community: CommunityView;
  social: boolean | undefined;
  feedBadge: { count: number; description: string };
  onSelect: (community: CommunityView) => void;
}) {
  const { t, l } = useI18n();
  return (
    <>
      <MemberSections
        label={l("Community destinations", "وجهات المجتمع")}
        value={community}
        appearance="segmented"
        items={[
          ...(social ? [["feed", l("Feed", "الدايرة")] as const] : []),
          ["pods", l("Pods", "المجموعات")],
          ...(social
            ? [
                ["friends", l("Friends", "الأصدقاء")] as const,
                ["challenges", l("Challenges", "التحديات")] as const,
              ]
            : []),
          ["leaderboard", t("leaderboard")],
        ]}
        badges={{ feed: feedBadge }}
        onSelect={onSelect}
      />
      {community === "feed" && (
        <div className="mt-4">
          <WorkoutFeed userId={userId} />
        </div>
      )}
      <div hidden={community !== "pods"}>
        <PodCommunity userId={userId} active={community === "pods"} />
      </div>
      <div hidden={community !== "friends" && community !== "challenges"}>
        <SocialPanel
          userId={userId}
          view={community === "challenges" ? "challenges" : "friends"}
          active={community === "friends" || community === "challenges"}
        />
      </div>
      {!social &&
        (community === "feed" || community === "friends" || community === "challenges") && (
          <div role="status" className="mt-4 space-y-3 text-sm">
            <p>
              {social === false
                ? l(
                    "The feed and friends aren't on for your account yet. Your Pods are open.",
                    "الفيد والأصدقاء مش متاحين لحسابك لسه. مجموعاتك متاحة.",
                  )
                : l(
                    "Couldn't check what's open for you. Connect to the internet, or open your Pods.",
                    "تعذر التأكد من المتاح لك. اتصل بالإنترنت أو افتح مجموعاتك.",
                  )}
            </p>
            <Button variant="outline" onClick={() => onSelect("pods")}>
              {l("Open Pods", "افتح المجموعات")}
            </Button>
          </div>
        )}
      <LeaderboardPanel userId={userId} active={community === "leaderboard"} />
    </>
  );
}
