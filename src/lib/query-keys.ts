/**
 * Query keys shared by more than one file. Build keys here so a query and the code that
 * refreshes it can never drift apart; a builder called with fewer parts matches every key under it.
 */
export const qk = {
  adminMembers: (...parts: unknown[]) => ["admin-members", ...parts] as const,
  adminPrograms: (...parts: unknown[]) => ["admin-programs", ...parts] as const,
  adminPvClaim: (...parts: unknown[]) => ["admin-pv-claim", ...parts] as const,
  adminPvQueue: (...parts: unknown[]) => ["admin-pv-queue", ...parts] as const,
  adminPvTasks: (...parts: unknown[]) => ["admin-pv-tasks", ...parts] as const,
  adminShopRewards: (...parts: unknown[]) => ["admin-shop-rewards", ...parts] as const,
  coachMemberNutrition: (...parts: unknown[]) => ["coach-member-nutrition", ...parts] as const,
  exerciseAlternatives: (...parts: unknown[]) => ["exercise-alternatives", ...parts] as const,
  exercises: (...parts: unknown[]) => ["exercises", ...parts] as const,
  foodLib: (...parts: unknown[]) => ["food-lib", ...parts] as const,
  gamification: (...parts: unknown[]) => ["gamification", ...parts] as const,
  leaderboard: (...parts: unknown[]) => ["leaderboard", ...parts] as const,
  linkedWorkout: (...parts: unknown[]) => ["linked-workout", ...parts] as const,
  me: (...parts: unknown[]) => ["me", ...parts] as const,
  myMembers: (...parts: unknown[]) => ["my-members", ...parts] as const,
  myPods: (...parts: unknown[]) => ["my-pods", ...parts] as const,
  myProgram: (...parts: unknown[]) => ["my-program", ...parts] as const,
  offlineNutritionTargets: (...parts: unknown[]) =>
    ["offline-nutrition-targets", ...parts] as const,
  photos: (...parts: unknown[]) => ["photos", ...parts] as const,
  podFeed: (...parts: unknown[]) => ["pod-feed", ...parts] as const,
  programAssignments: (...parts: unknown[]) => ["program-assignments", ...parts] as const,
  programEditorExercises: (...parts: unknown[]) => ["program-editor-exercises", ...parts] as const,
  programVersions: (...parts: unknown[]) => ["program-versions", ...parts] as const,
  progress: (...parts: unknown[]) => ["progress", ...parts] as const,
  pv: (...parts: unknown[]) => ["pv", ...parts] as const,
  rewards: (...parts: unknown[]) => ["rewards", ...parts] as const,
  sessions: (...parts: unknown[]) => ["sessions", ...parts] as const,
  shields: (...parts: unknown[]) => ["shields", ...parts] as const,
  staffOffline: (...parts: unknown[]) => ["staff-offline", ...parts] as const,
  targets: (...parts: unknown[]) => ["targets", ...parts] as const,
  today: (...parts: unknown[]) => ["today", ...parts] as const,
  trainingFeatures: (...parts: unknown[]) => ["training-features", ...parts] as const,
  trainingRolloutAdmin: (...parts: unknown[]) => ["training-rollout-admin", ...parts] as const,
  trainingSchedule: (...parts: unknown[]) => ["training-schedule", ...parts] as const,
  trainingSuggestion: (...parts: unknown[]) => ["training-suggestion", ...parts] as const,
  workoutFeed: (...parts: unknown[]) => ["workout-feed", ...parts] as const,
  workoutHistoryDetail: (...parts: unknown[]) => ["workout-history-detail", ...parts] as const,
  /** One page of workout history. Fixed length, so the first unfiltered page is one cache entry. */
  sessionPage: (user: string, page: number, q?: string, from?: string, to?: string) =>
    ["sessions", user, page, q, from, to] as const,
};

/** Every cached view of a member's workout history. */
export const workoutHistoryKeys = (user: string) => [
  qk.sessions(user),
  qk.linkedWorkout(user),
  qk.workoutHistoryDetail(user),
];
