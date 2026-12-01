import { qk } from "@/lib/query-keys";
import { displayName } from "@/features/exercises/exercise-name";
import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { Dumbbell, Flame, HandFist, Trash2, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { featureCall } from "@/features/experience/api";
import { WorkoutShareCard } from "@/features/workouts/workout-share-card";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { useUnits } from "@/hooks/use-units";
import { startDraft } from "@/hooks/use-workout";
import { friendlyDay } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { useOnline } from "@/hooks/use-online";
import { displayWeight, formatMeasure, weightUnit } from "@/lib/units";
import { changeWorkout, readWorkout } from "@/features/workouts/workout-store";
import { syncWorkout } from "@/features/workouts/workout-sync";
import {
  feedPage,
  postActivityDate,
  postReceipt,
  type FeedPage,
  type FeedPost,
} from "./feed-contracts";

const call = (op: string, data: Record<string, string | number | boolean | null> = {}) =>
  featureCall("feed_action", { _op: op, _data: data }, (value) => value);

/**
 * Workouts shared by the member, accepted friends and opted-in pod mates.
 * Online only: nothing here is queued. `preview` shows the latest few without paging.
 */
export function WorkoutFeed({ userId, preview = false }: { userId: string; preview?: boolean }) {
  const { data: features } = useTrainingFeatures(userId);
  if (!features?.social) return null;
  return <FeedContent userId={userId} preview={preview} />;
}

function FeedContent({ userId, preview }: { userId: string; preview: boolean }) {
  const { locale, l } = useI18n();
  const online = useOnline();
  const qc = useQueryClient();
  const key = ["workout-feed", userId, preview];
  const query = useInfiniteQuery({
    queryKey: key,
    enabled: online,
    retry: 0,
    staleTime: 30000,
    initialPageParam: null as FeedPost | null,
    queryFn: async ({ pageParam }) =>
      feedPage.parse(
        await call("list", {
          limit: preview ? 3 : 10,
          ...(pageParam ? { before_at: pageParam.created_at, before_id: pageParam.id } : {}),
        }),
      ),
    getNextPageParam: (page: FeedPage) => (page.more && !preview ? page.posts.at(-1) : undefined),
  });
  const posts = query.data?.pages.flatMap((page) => page.posts) ?? [];
  const autoShare = query.data?.pages[0]?.auto_share ?? false;
  // Reactions update the cached post in place; the server count stays authoritative on refetch.
  const patch = (id: string, change: (post: FeedPost) => FeedPost | null) =>
    qc.setQueriesData<InfiniteData<FeedPage>>(
      { queryKey: qk.workoutFeed(userId) },
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            posts: page.posts.flatMap((post) => {
              if (post.id !== id) return [post];
              const next = change(post);
              return next ? [next] : [];
            }),
          })),
        },
    );
  // Today's preview stays hidden unless it has posts to show.
  if (preview && (!online || query.isPending || query.isError)) return null;
  if (!online)
    return (
      <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
        <WifiOff aria-hidden className="size-4 shrink-0" />
        {l("Connect to see your circle's workouts.", "اتصل بالإنترنت لتشوف تمارين دايرتك.")}
      </p>
    );
  if (query.isPending)
    return (
      <p role="status" className="py-4 text-sm text-muted-foreground">
        {l("Loading workouts…", "جارٍ تحميل التمارين…")}
      </p>
    );
  if (query.isError)
    return (
      <div role="alert" className="space-y-2 py-4 text-sm">
        <p>{l("Could not load the feed.", "تعذر تحميل التمارين.")}</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          {l("Retry", "إعادة المحاولة")}
        </Button>
      </div>
    );
  if (preview && !posts.length) return null;
  return (
    <section aria-label={l("Workout feed", "تمارين الدايرة")} className="space-y-3">
      {preview && (
        <h2 className="font-heading text-base font-bold">{l("From your circle", "من دايرتك")}</h2>
      )}
      {!preview && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={autoShare}
            onChange={(e) => {
              const on = e.target.checked;
              qc.setQueriesData<InfiniteData<FeedPage>>(
                { queryKey: qk.workoutFeed(userId) },
                (data) =>
                  data && {
                    ...data,
                    pages: data.pages.map((page) => ({ ...page, auto_share: on })),
                  },
              );
              void call("auto_share", { on })
                .catch(() => toast.error(l("Could not save. Try again.", "تعذر الحفظ. حاول تاني.")))
                // Refetch either way so a failed save shows the server's value again.
                .finally(() => qc.invalidateQueries({ queryKey: qk.workoutFeed(userId) }));
            }}
          />
          {l(
            "Post every finished workout automatically (friends and pod)",
            "انشر كل تمرين تخلّصه تلقائياً (الأصدقاء والمجموعة)",
          )}
        </label>
      )}
      {!posts.length && (
        <p className="py-2 text-sm text-muted-foreground">
          {l(
            "No workouts yet. Finish a workout and tap Post to feed, or add friends in Friends.",
            "لسه مفيش تمارين. خلّص تمرين واضغط انشر، أو ضيف أصحاب من الأصدقاء.",
          )}
        </p>
      )}
      <ul className="space-y-3">
        {posts.map((post) => (
          <li key={post.id}>
            <PostCard post={post} userId={userId} onPatch={patch} />
          </li>
        ))}
      </ul>
      {preview ? (
        <Link
          to="/rewards"
          search={{ section: "community", community: "feed" }}
          className="inline-flex min-h-11 items-center text-sm text-gold underline underline-offset-4"
        >
          {l("See all workouts", "كل التمارين")}
        </Link>
      ) : (
        query.hasNextPage && (
          <Button
            variant="outline"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {l("Show older workouts", "تمارين أقدم")}
          </Button>
        )
      )}
    </section>
  );
}

function PostCard({
  post,
  userId,
  onPatch,
}: {
  post: FeedPost;
  userId: string;
  onPatch: (id: string, change: (post: FeedPost) => FeedPost | null) => void;
}) {
  const { locale, l } = useI18n();
  const units = useUnits(userId);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const s = post.summary;
  const weight = (kg: number) => `${formatMeasure(displayWeight(kg, units))} ${weightUnit(units)}`;
  const stats = [
    s.duration_seconds != null && {
      label: l("Duration", "المدة"),
      value: l(
        `${Math.round(s.duration_seconds / 60)} min`,
        `${Math.round(s.duration_seconds / 60)} د`,
      ),
    },
    s.volume_kg > 0
      ? { label: l("Volume", "الحجم"), value: weight(s.volume_kg) }
      : s.hold_seconds > 0 && {
          label: l("Hold", "الثبات"),
          value: l(`${s.hold_seconds} s`, `${s.hold_seconds} ث`),
        },
    { label: l("Working sets", "مجموعات العمل"), value: String(s.working_sets) },
  ].filter((stat): stat is { label: string; value: string } => !!stat);
  const react = async (kind: "respect" | "fire") => {
    const next = post.reaction === kind ? null : kind;
    setBusy(true);
    try {
      await call("react", { post_id: post.id, kind: next });
      onPatch(post.id, (p) => ({
        ...p,
        reaction: next,
        respect: p.respect - (p.reaction === "respect" ? 1 : 0) + (next === "respect" ? 1 : 0),
        fire: p.fire - (p.reaction === "fire" ? 1 : 0) + (next === "fire" ? 1 : 0),
      }));
    } catch {
      toast.error(l("Could not react. Try again.", "تعذر التفاعل. حاول تاني."));
    } finally {
      setBusy(false);
    }
  };
  // Starts a free session with this post's exercises and set counts; weights come
  // from the member's own history in the session, never from the post.
  const doWorkout = async () => {
    const draft = await readWorkout(userId);
    if (draft.session) {
      toast.error(
        l("Finish or discard your current workout first.", "خلّص أو الغِ تمرينك الحالي الأول."),
      );
      return;
    }
    const plan = s.exercises.flatMap((e) => {
      const exercise = draft.exercises.find((x) => x.id === e.exercise_id);
      return exercise
        ? [{ id: e.exercise_id, sets: Math.max(1, Math.ceil(e.sets)), reps: "", exercise }]
        : [];
    });
    if (!plan.length) {
      toast.error(
        l(
          "Open Train once to download the exercise library.",
          "افتح التدريب مرة لتحميل مكتبة التمارين.",
        ),
      );
      return;
    }
    await changeWorkout(userId, (w) => startDraft(w, s.title, plan));
    void syncWorkout(userId).catch(() => {});
    const skipped = s.exercises.length - plan.length;
    if (skipped)
      toast.info(
        l(
          `${skipped} exercise${skipped === 1 ? " is" : "s are"} not in your library and ${skipped === 1 ? "was" : "were"} left out.`,
          `${skipped} من التمارين مش في مكتبتك واتشالوا.`,
        ),
      );
    void navigate({ to: "/train" });
  };
  const remove = async () => {
    if (!window.confirm(l("Remove this workout from the feed?", "تشيل التمرين ده من الدايرة؟")))
      return;
    setBusy(true);
    try {
      await call("unshare", { post_id: post.id });
      onPatch(post.id, () => null);
    } catch {
      toast.error(l("Could not remove. Try again.", "تعذر الحذف. حاول تاني."));
      setBusy(false);
    }
  };
  const audience = {
    friends: l("Friends", "الأصدقاء"),
    pod: l("Pod", "المجموعة"),
    both: l("Friends and pod", "الأصدقاء والمجموعة"),
  };
  return (
    <article
      className="surface-card space-y-3 bg-card p-4"
      aria-label={`${post.author}: ${s.title}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-sm">
          <span className="font-semibold">{post.mine ? l("You", "إنت") : post.author}</span>{" "}
          <span className="text-muted-foreground">
            <bdi>{friendlyDay(post.created_at, locale)}</bdi>
          </span>
        </p>
        {post.audience && (
          <span className="text-xs text-muted-foreground">{audience[post.audience]}</span>
        )}
      </header>
      <h3 className="break-words font-heading text-lg font-bold">{s.title}</h3>
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        {stats.map((stat) => (
          <div key={stat.label}>
            <dt className="text-xs text-muted-foreground">{stat.label}</dt>
            <dd className="font-display text-xl font-extrabold tabular-nums">
              <bdi>{stat.value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {!!s.exercises.length && (
        <ul className="space-y-1.5 text-sm" aria-label={l("Exercises", "التمارين")}>
          {s.exercises.slice(0, 4).map((e) => (
            <li key={e.exercise_id} className="flex items-center justify-between gap-3">
              <span className="min-w-0 break-words">
                {displayName((locale === "ar" && e.name_ar) || e.name_en)}
              </span>
              <span className="flex shrink-0 items-center gap-2 tabular-nums">
                {e.new_best && (
                  <span className="rounded-full bg-gold/15 px-2 py-0.5 text-xs font-semibold text-gold">
                    {l("New best", "أفضل رقم جديد")}
                  </span>
                )}
                {e.best && (
                  <bdi dir="ltr" className="text-muted-foreground">
                    {weight(e.best.weight_kg)} × {e.best.reps}
                  </bdi>
                )}
              </span>
            </li>
          ))}
          {s.exercise_count > 4 && (
            <li className="text-muted-foreground">
              {l(`+${s.exercise_count - 4} more`, `+${s.exercise_count - 4} تمارين أخرى`)}
            </li>
          )}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {post.mine ? (
          <p className="me-auto flex gap-4 text-sm text-muted-foreground tabular-nums">
            <span className="flex items-center gap-1">
              <HandFist aria-hidden className="size-4" />
              <bdi>{post.respect}</bdi>
              <span className="sr-only">{l("Respect", "احترام")}</span>
            </span>
            <span className="flex items-center gap-1">
              <Flame aria-hidden className="size-4" />
              <bdi>{post.fire}</bdi>
              <span className="sr-only">{l("Fire", "نار")}</span>
            </span>
          </p>
        ) : (
          <div className="me-auto flex gap-2">
            {(
              [
                ["respect", HandFist, l("Respect", "احترام"), post.respect],
                ["fire", Flame, l("Fire", "نار"), post.fire],
              ] as const
            ).map(([kind, Icon, label, count]) => (
              <Button
                key={kind}
                size="sm"
                variant={post.reaction === kind ? "default" : "outline"}
                aria-pressed={post.reaction === kind}
                disabled={busy}
                onClick={() => void react(kind)}
              >
                <Icon aria-hidden className="size-4" />
                {label}
                <bdi className="tabular-nums">{count}</bdi>
              </Button>
            ))}
          </div>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void doWorkout()
              .catch((e: Error) => toast.error(e.message))
              .finally(() => setBusy(false));
          }}
        >
          <Dumbbell aria-hidden className="size-4" />
          {l("Do this workout", "اعمل التمرين ده")}
        </Button>
        {post.mine && (
          <>
            <WorkoutShareCard
              receipt={postReceipt(post)}
              memberId={userId}
              units={units}
              newBest={new Set(s.exercises.filter((e) => e.new_best).map((e) => e.exercise_id))}
              activityDate={postActivityDate(post)}
            />
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>
              <Trash2 aria-hidden className="size-4" />
              {l("Remove", "حذف")}
            </Button>
          </>
        )}
      </div>
    </article>
  );
}
