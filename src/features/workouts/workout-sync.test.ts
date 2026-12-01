import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import {
  appendSet,
  changeWorkout,
  emptyWorkout,
  readWorkout,
} from "@/features/workouts/workout-store";
import {
  deleteWorkoutSets,
  editWorkoutSet,
  restoreWorkoutSets,
} from "@/features/workouts/workout-editor";
const mock = vi.hoisted(() => ({
  user: "",
  writes: [] as Record<string, unknown>[],
  accept: true,
  onWrite: null as (() => Promise<void>) | null,
  onDelete: null as (() => Promise<void>) | null,
  serverFinished: null as string | null,
  finishAccepted: true,
  finishes: 0,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: mock.user }, access_token: "test-token" } },
      }),
      getUser: async () => ({ data: { user: { id: mock.user } }, error: null }),
    },
    from: (table: string) => {
      let row: Record<string, unknown> = {},
        operation = "read";
      const query = {
        setHeader: () => query,
        select: () => query,
        eq: () => query,
        is: () => query,
        maybeSingle: async () => ({
          data:
            table === "profiles"
              ? { id: mock.user, access_active: true }
              : { id: "session", finished_at: mock.serverFinished },
          error: null,
        }),
        update: () => {
          operation = "finish";
          return query;
        },
        upsert: (value: Record<string, unknown>) => {
          row = value;
          operation = "write";
          return query;
        },
        delete: () => {
          operation = "delete";
          return query;
        },
        abortSignal: () => {
          if (table === "workout_sessions" && operation === "finish") {
            mock.finishes++;
            return Promise.resolve({
              data: mock.finishAccepted ? [{ id: "session" }] : [],
              error: null,
            });
          }
          if (table !== "set_logs") return query;
          return (async () => {
            if (operation === "write") {
              mock.writes.push(row);
              const callback = mock.onWrite;
              mock.onWrite = null;
              await callback?.();
              return { data: mock.accept ? [{ id: row["id"] }] : [], error: null };
            }
            const callback = mock.onDelete;
            mock.onDelete = null;
            await callback?.();
            return { data: [], error: null };
          })();
        },
      };
      return query;
    },
  },
}));
import { syncWorkout } from "@/features/workouts/workout-sync";
beforeEach(() => {
  mock.user = crypto.randomUUID();
  mock.writes = [];
  mock.accept = true;
  mock.onWrite = null;
  mock.onDelete = null;
  mock.serverFinished = null;
  mock.finishAccepted = true;
  mock.finishes = 0;
});
async function seed() {
  return changeWorkout(mock.user, () =>
    appendSet(
      {
        ...emptyWorkout(mock.user),
        session: {
          id: "session",
          member_id: mock.user,
          title: "Test",
          started_at: new Date().toISOString(),
          synced: true,
        },
      },
      { exercise_id: "bench", reps: 5, weight_kg: 50, rpe: null },
    ),
  );
}
it("sends a newer edit after an older write completes and never sends local bookkeeping", async () => {
  const w = await seed(),
    row = w.sets[0]!;
  mock.onWrite = async () => {
    await changeWorkout(mock.user, (c) =>
      editWorkoutSet(c, row["id"], 0, { reps: 8, weight_kg: 55, rpe: 8 }),
    );
  };
  await syncWorkout(mock.user);
  expect(mock.writes.map((r) => r["reps"])).toEqual([5, 8]);
  expect(mock.writes.every((r) => !("localRevision" in r) && !("sync" in r))).toBe(true);
  expect((await readWorkout(mock.user)).sets[0]).toMatchObject({ reps: 8, sync: "synced" });
});
it("retains a write when RLS accepts no row", async () => {
  await seed();
  mock.accept = false;
  await syncWorkout(mock.user);
  expect((await readWorkout(mock.user)).sets[0]?.sync).toBe("pending");
  expect((await readWorkout(mock.user)).error).toContain("not accepted");
});
it("replays an undo made while its deletion acknowledgement was in flight", async () => {
  const w = await seed(),
    row = w.sets[0]!;
  await changeWorkout(mock.user, (c) => deleteWorkoutSets(c, row["id"]));
  mock.onDelete = async () => {
    await changeWorkout(mock.user, (c) => restoreWorkoutSets(c, [row]));
  };
  await syncWorkout(mock.user);
  expect(mock.writes.map((r) => r["id"])).toEqual([row["id"]]);
  expect((await readWorkout(mock.user)).sets[0]?.sync).toBe("synced");
});

it("retains a completion receipt only after sets and session are accepted", async () => {
  await seed();
  await changeWorkout(mock.user, (w) => ({
    ...w,
    phase: "finishing",
    finishedAt: new Date(Date.now() + 1000).toISOString(),
  }));
  mock.finishAccepted = false;
  await syncWorkout(mock.user);
  let w = await readWorkout(mock.user);
  expect(w.session?.id).toBe("session");
  expect(w.completion).toBeUndefined();
  expect(w.error).toContain("not accepted");
  mock.finishAccepted = true;
  await syncWorkout(mock.user);
  w = await readWorkout(mock.user);
  expect(w.session).toBeNull();
  expect(w.sets).toEqual([]);
  expect(w.completion).toMatchObject({
    id: "session",
    loggedSets: 1,
    workingSets: 1,
    volumeKg: 250,
  });
  expect(mock.writes).toHaveLength(1);
});

it("recovers the same receipt after a lost finish acknowledgement without a second finish", async () => {
  await seed();
  mock.serverFinished = new Date(Date.now() + 1000).toISOString();
  await changeWorkout(mock.user, (w) => ({
    ...w,
    phase: "finishing",
    finishedAt: mock.serverFinished,
    sets: w.sets.map((set) => ({ ...set, sync: "synced" })),
  }));
  await syncWorkout(mock.user);
  const receipt = (await readWorkout(mock.user)).completion;
  expect(receipt).toMatchObject({ id: "session", volumeKg: 250 });
  await syncWorkout(mock.user);
  expect((await readWorkout(mock.user)).completion).toEqual(receipt);
  expect(mock.finishes).toBe(0);
});

it("skips an open workout that the server has fully acknowledged", async () => {
  const { workoutNeedsSync } = await import("@/features/workouts/workout-sync");
  const base = emptyWorkout("member");
  const session = { id: "session", started_at: "2026-11-20T10:00:00.000Z", synced: true };
  const idle = { ...base, session } as unknown as Parameters<typeof workoutNeedsSync>[0];
  expect(workoutNeedsSync(base)).toBe(false);
  expect(workoutNeedsSync(idle)).toBe(false);
  expect(workoutNeedsSync({ ...idle, session: { ...session, synced: false } } as never)).toBe(true);
  expect(workoutNeedsSync({ ...idle, phase: "finishing" })).toBe(true);
  expect(workoutNeedsSync({ ...idle, error: "Connection interrupted" })).toBe(true);
  expect(workoutNeedsSync({ ...idle, sets: [{ id: "set", sync: "pending" }] } as never)).toBe(true);
});
