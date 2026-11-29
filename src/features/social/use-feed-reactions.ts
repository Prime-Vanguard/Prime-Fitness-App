import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { featureCall } from "@/features/experience/api";
import { useOnline } from "@/hooks/use-online";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { feedPage } from "./feed-contracts";

const seenKey = (userId: string) => `pf-feed-reactions-seen:${userId}`;
const readSeen = (userId: string) => {
  try {
    return Number(localStorage.getItem(seenKey(userId)) ?? 0) || 0;
  } catch {
    return 0;
  }
};

/** Reactions from others on the member's own posts in the latest feed page. */
export function reactionsOnMine(
  posts: { mine: boolean; respect: number; fire: number; reaction: string | null }[],
) {
  return posts
    .filter((post) => post.mine)
    .reduce((sum, post) => sum + post.respect + post.fire - (post.reaction ? 1 : 0), 0);
}

/**
 * New reactions since the member last opened Feed, for the Community/Feed badge.
 * ponytail: counts only the latest 20 posts and nets out removed reactions; a server-side
 * "unseen" counter is the upgrade if members want exact numbers.
 */
export function useFeedReactions(userId: string) {
  const online = useOnline();
  const { data: features } = useTrainingFeatures(userId);
  // Keyed by member so a sign-in switch on the same screen never reuses another count.
  const [stored, setStored] = useState(() => ({ userId, value: readSeen(userId) }));
  const seen = stored.userId === userId ? stored.value : readSeen(userId);
  if (stored.userId !== userId) setStored({ userId, value: seen });
  const { data: total } = useQuery({
    queryKey: ["workout-feed-reactions", userId],
    enabled: online && !!features?.social,
    retry: 0,
    staleTime: 60000,
    queryFn: async () =>
      reactionsOnMine(
        feedPage.parse(
          await featureCall("feed_action", { _op: "list", _data: { limit: 20 } }, (v) => v),
        ).posts,
      ),
  });
  const markSeen = useCallback(() => {
    if (total == null) return;
    try {
      localStorage.setItem(seenKey(userId), String(total));
    } catch {
      // Private mode: the badge simply clears for this visit only.
    }
    setStored({ userId, value: total });
  }, [total, userId]);
  return { unseen: total == null ? 0 : Math.max(0, total - seen), markSeen };
}
