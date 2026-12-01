import { z } from "zod";
import { activityDay } from "@/lib/dates";
import type { WorkoutCompletion } from "@/features/workouts/workout-completion";

const amount = z.coerce.number().finite().nonnegative();
export const feedPost = z.object({
  id: z.string().uuid(),
  member_id: z.string().uuid(),
  author: z.string().max(200),
  mine: z.boolean(),
  audience: z.enum(["friends", "pod", "both"]).nullable(),
  created_at: z.string(),
  respect: z.number().int().nonnegative(),
  fire: z.number().int().nonnegative(),
  reaction: z.enum(["respect", "fire"]).nullable(),
  summary: z.object({
    title: z.string().max(200),
    finished_at: z.string(),
    duration_seconds: z.number().int().nonnegative().nullable(),
    volume_kg: amount,
    working_sets: amount,
    hold_seconds: amount,
    exercise_count: z.number().int().nonnegative(),
    exercises: z
      .array(
        z.object({
          exercise_id: z.string().uuid(),
          name_en: z.string(),
          name_ar: z.string().nullable(),
          sets: amount,
          best: z.object({ weight_kg: amount, reps: z.number().int().positive() }).nullable(),
          new_best: z.boolean(),
        }),
      )
      .max(12),
  }),
});
export type FeedPost = z.output<typeof feedPost>;
export const feedPage = z.object({
  posts: z.array(feedPost).max(20),
  more: z.boolean(),
  auto_share: z.boolean().nullable(),
});
export type FeedPage = z.output<typeof feedPage>;
export type Audience = NonNullable<FeedPost["audience"]>;

/** A post as a share-card receipt, so own posts can be shared as an image too. */
export function postReceipt(post: FeedPost): WorkoutCompletion {
  const s = post.summary;
  const finished = Date.parse(s.finished_at);
  return {
    id: post.id,
    title: s.title,
    startedAt: new Date(finished - (s.duration_seconds ?? 0) * 1000).toISOString(),
    finishedAt: s.finished_at,
    durationSeconds: s.duration_seconds ?? 0,
    exercises: s.exercise_count,
    loggedSets: 0,
    workingSets: s.working_sets,
    volumeKg: s.volume_kg,
    holdSeconds: s.hold_seconds,
    topSets: s.exercises.flatMap((e) =>
      e.best
        ? [
            {
              exerciseId: e.exercise_id,
              name: e.name_en,
              nameAr: e.name_ar,
              weightKg: e.best.weight_kg,
              reps: e.best.reps,
              e1rm: 0,
            },
          ]
        : [],
    ),
  };
}

/** The Cairo day for posts without real times (the card then hides the duration). */
export const postActivityDate = (post: FeedPost) =>
  post.summary.duration_seconds == null ? activityDay(post.summary.finished_at) : null;
