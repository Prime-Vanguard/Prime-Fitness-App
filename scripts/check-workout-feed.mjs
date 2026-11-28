import assert from "node:assert/strict";
import { createTestDatabase } from "./test-database.mjs";

// Members: 1 admin, 2 author, 3 friend, 4 stranger, 5 pod mate, 6 blocked friend.
const db = await createTestDatabase();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const as = (n) =>
  db.exec(
    `RESET ROLE;SELECT set_config('request.jwt.claim.sub','${id(n)}',false);SET ROLE authenticated`,
  );
const root = () => db.exec("RESET ROLE");
let checks = 0;
const eq = (a, b) => {
  assert.deepEqual(a, b);
  checks++;
};
const denied = async (sql, args = []) => {
  await assert.rejects(db.query(sql, args));
  checks++;
};
const feed = (op, data = {}) =>
  scalar("SELECT public.feed_action($1,$2::jsonb)", [op, JSON.stringify(data)]);
const list = async (data = {}) => (await feed("list", data)).posts;
// A native session: sets are logged while open, then the finish fires the triggers.
const session = async (n, member, title, minutesAgo, sets) => {
  await root();
  await db.query(
    `INSERT INTO public.workout_sessions(id,member_id,title,started_at,origin) VALUES($1,$2,$3,now()-make_interval(mins=>$4+45),'native')`,
    [id(n), id(member), title, minutesAgo],
  );
  for (const [i, [exercise, weight, reps]] of sets.entries())
    await db.query(
      `INSERT INTO public.set_logs(session_id,member_id,exercise_id,set_number,reps,weight_kg,created_at) VALUES($1,$2,$3,$4,$5,$6,now()-make_interval(mins=>$7))`,
      [id(n), id(member), exercise, i + 1, reps, weight, minutesAgo + 30 - i],
    );
  await as(member);
  await db.query(
    "UPDATE public.workout_sessions SET finished_at=now()-make_interval(mins=>$2) WHERE id=$1",
    [id(n), minutesAgo],
  );
};

try {
  await db.exec("ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created");
  for (let n = 1; n <= 6; n++)
    await db.exec(
      `INSERT INTO auth.users(id,email) VALUES('${id(n)}','feed-${n}@test.invalid');INSERT INTO public.profiles(id,display_name) VALUES('${id(n)}','Member ${n}');INSERT INTO public.user_roles(user_id,role) VALUES('${id(n)}','${n === 1 ? "admin" : "member"}')`,
    );
  const [bench, row] = (
    await db.query("SELECT id FROM public.exercises ORDER BY name_en LIMIT 2")
  ).rows.map((r) => r.id);
  await root();
  await db.exec(`UPDATE public.training_rollout SET enabled=true;
    INSERT INTO public.friendships VALUES('${id(2)}','${id(3)}','${id(2)}','accepted'),('${id(2)}','${id(6)}','${id(2)}','accepted');
    INSERT INTO public.member_blocks VALUES('${id(6)}','${id(2)}');
    INSERT INTO public.pods(id,name,leader_id) VALUES('${id(50)}','Pod','${id(5)}');
    INSERT INTO public.pod_members(pod_id,member_id) VALUES('${id(50)}','${id(2)}');`);

  // An earlier 40 kg × 8 makes this session's 50 kg × 8 a new best; row is a first attempt.
  await session(10, 2, "Old push", 600, [[bench, 40, 8]]);
  await session(11, 2, "Push day", 60, [
    [bench, 50, 8],
    [bench, 45, 8],
    [row, 30, 10],
  ]);
  await as(2);
  await denied("SELECT public.feed_action('share',$1::jsonb)", [
    JSON.stringify({ session_id: id(11), audience: "everyone" }),
  ]);
  const { id: post } = await feed("share", { session_id: id(11), audience: "friends" });
  eq((await feed("share", { session_id: id(11), audience: "friends" })).id, post);
  const [own] = await list();
  eq([own.mine, own.audience, own.author], [true, "friends", "Member 2"]);
  const summary = own.summary;
  eq(Object.keys(summary).sort(), [
    "duration_seconds",
    "exercise_count",
    "exercises",
    "finished_at",
    "hold_seconds",
    "title",
    "volume_kg",
    "working_sets",
  ]);
  eq(
    [summary.title, summary.volume_kg, summary.working_sets, summary.duration_seconds],
    ["Push day", 1060, 3, 2700],
  );
  eq(
    summary.exercises.map((e) => [e.exercise_id, e.sets, e.best, e.new_best]),
    [
      [bench, 2, { weight_kg: 50, reps: 8 }, true],
      [row, 1, { weight_kg: 30, reps: 10 }, false],
    ],
  );
  // Someone else's session or an unknown one cannot be shared.
  await as(3);
  await denied("SELECT public.feed_action('share',$1::jsonb)", [
    JSON.stringify({ session_id: id(11), audience: "friends" }),
  ]);

  // Friends see it and react; strangers, blocked members and pod mates (friends only) do not.
  eq(
    (await list()).map((p) => [p.id, p.mine, p.audience]),
    [[post, false, null]],
  );
  await feed("react", { post_id: post, kind: "respect" });
  eq((await list())[0].respect, 1);
  await feed("react", { post_id: post, kind: "fire" });
  eq(((p) => [p.respect, p.fire, p.reaction])((await list())[0]), [0, 1, "fire"]);
  await feed("react", { post_id: post, kind: null });
  eq((await list())[0].reaction, null);
  for (const n of [4, 5, 6]) {
    await as(n);
    eq(await list(), []);
    await denied("SELECT public.feed_action('react',$1::jsonb)", [
      JSON.stringify({ post_id: post, kind: "fire" }),
    ]);
  }
  await as(2);
  await denied("SELECT public.feed_action('react',$1::jsonb)", [
    JSON.stringify({ post_id: post, kind: "fire" }),
  ]);

  // Pod reach needs both the pod audience and the author's pod opt-in.
  await feed("share", { session_id: id(11), audience: "both" });
  await as(5);
  eq(await list(), []);
  await root();
  await db.exec(`UPDATE public.profiles SET pod_feed_opt_in=true WHERE id='${id(2)}'`);
  await as(5);
  eq((await list()).length, 1);
  await as(4);
  eq(await list(), []);
  await as(6);
  eq(await list(), []);

  // Paging: one post per page with a cursor, newest share first.
  await as(2);
  await feed("share", { session_id: id(10), audience: "friends" });
  await as(3);
  const first = await feed("list", { limit: 1 });
  eq([first.posts.length, first.more, first.posts[0].summary.title], [1, true, "Old push"]);
  const second = await feed("list", {
    limit: 1,
    before_at: first.posts[0].created_at,
    before_id: first.posts[0].id,
  });
  eq([second.posts.length, second.more, second.posts[0].id], [1, false, post]);

  // A paused author's posts disappear; unsharing removes a post for everyone.
  await as(1);
  await db.exec(`UPDATE public.profiles SET access_active=false WHERE id='${id(2)}'`);
  await as(3);
  eq(await list(), []);
  await as(1);
  await db.exec(`UPDATE public.profiles SET access_active=true WHERE id='${id(2)}'`);
  await as(2);
  await feed("unshare", { post_id: post });
  await as(3);
  eq(
    (await list()).map((p) => p.summary.title),
    ["Old push"],
  );
  await denied("SELECT public.feed_action('unshare',$1::jsonb)", [
    JSON.stringify({ post_id: post }),
  ]);

  // Re-sharing after a late set rebuilds the snapshot and moves the post to the top.
  await root();
  await db.query(
    "INSERT INTO public.set_logs(session_id,member_id,exercise_id,set_number,reps,weight_kg) VALUES($1,$2,$3,4,5,100)",
    [id(11), id(2), bench],
  );
  await session(13, 2, "Pull", 30, [[row, 40, 5]]);
  await as(2);
  await feed("share", { session_id: id(11), audience: "pod" });
  await feed("share", { session_id: id(13), audience: "pod" });
  await as(5);
  const podView = await list();
  eq(
    podView.map((p) => [p.summary.title, p.summary.volume_kg, p.summary.working_sets]),
    [
      ["Pull", 200, 1],
      ["Push day", 1560, 4],
    ],
  );
  // Posts the friend cannot see must not use up the author's page slots.
  await as(3);
  eq(
    (await feed("list", { limit: 1 })).posts.map((p) => p.summary.title),
    ["Old push"],
  );
  // Overlong display names are trimmed so one profile cannot break the feed contract.
  await root();
  await db.exec(`UPDATE public.profiles SET display_name=repeat('x',250) WHERE id='${id(2)}'`);
  await as(3);
  eq((await list())[0].author.length, 100);

  // Auto-share posts the next finished workout to friends and pod.
  eq((await feed("auto_share", { on: true })).on, true);
  eq((await feed("list")).auto_share, true);
  await session(12, 3, "Legs", 5, [[row, 20, 12]]);
  await as(2);
  eq(
    (await list()).some((p) => p.summary.title === "Legs"),
    true,
  );

  // No direct table access; no privileged public functions; anon cannot call the feed.
  await as(3);
  await denied("SELECT * FROM public.workout_posts");
  await denied("SELECT * FROM public.workout_post_reactions");
  await denied(
    `INSERT INTO public.workout_post_reactions(post_id,member_id,kind) VALUES('${post}','${id(3)}','fire')`,
  );
  await denied(`UPDATE public.workout_posts SET summary='{}' WHERE member_id='${id(3)}'`);
  await denied("SELECT private.workout_post_summary($1)", [id(11)]);
  await denied("SELECT private.publish_workout_post($1,$2,'both')", [id(3), id(12)]);
  await db.exec("RESET ROLE;SET ROLE anon");
  await denied("SELECT public.feed_action('list')");
  await root();
  eq(
    await scalar(
      "SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='feed_action' AND p.prosecdef",
    ),
    0,
  );
  console.log(`Workout feed: ${checks} checks passed`);
} finally {
  await db.close();
}
