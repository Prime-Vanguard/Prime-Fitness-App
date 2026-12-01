import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";

// Isolated Postgres/WASM: no remote credentials, no writes to the live project.
const db = new PGlite();
let checks = 0;
const a = "00000000-0000-4000-8000-000000000001";
const b = "00000000-0000-4000-8000-000000000002";
const outsider = "00000000-0000-4000-8000-000000000003";
const pod = "00000000-0000-4000-8000-000000000010";
const session = "00000000-0000-4000-8000-000000000020";
const eq = (actual, expected) => {
  assert.deepEqual(actual, expected);
  checks++;
};
async function as(user) {
  await db.exec(
    `RESET ROLE; SELECT set_config('request.jwt.claim.sub','${user}',false); SET ROLE authenticated;`,
  );
}
async function count(table) {
  return Number((await db.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
}
async function denied(
  sql,
  pattern = /policy|permission|Not allowed|monthly|activity|streak|Shields/,
) {
  await assert.rejects(db.exec(sql), pattern);
  checks++;
}
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA auth,storage,public TO authenticated,anon,service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}',raw_app_meta_data jsonb DEFAULT '{}');
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean DEFAULT false,file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array($1,'/') $$;
    CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN END $$;
  `);
  const files = (await readdir(new URL("../supabase/migrations/", import.meta.url)))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const file of files) {
    try {
      await db.exec(
        await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"),
      );
    } catch (error) {
      throw new Error(`Migration ${file}: ${error.message}`, { cause: error });
    }
  }
  await db.exec(`
    ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created;
    INSERT INTO auth.users(id,email) VALUES ('${a}','a@test.invalid'),('${b}','b@test.invalid'),('${outsider}','c@test.invalid');
    INSERT INTO public.profiles(id,display_name,onboarding_completed,pod_feed_opt_in,leaderboard_opt_in) VALUES ('${a}','Member A',true,true,true),('${b}','Member B',true,true,true),('${outsider}','Outsider',true,true,true);
    INSERT INTO public.pods(id,name,leader_id) VALUES ('${pod}','Test Pod','${a}');
    INSERT INTO public.pod_members(pod_id,member_id) VALUES ('${pod}','${b}');
  `);
  await as(a);
  await db.exec(
    `INSERT INTO public.saved_meals(member_id,name,kind,items) VALUES ('${a}','Shake','food','[{"name":"Whey","calories":120,"protein_g":24,"carbs_g":3,"fat_g":1}]')`,
  );
  eq(await count("public.saved_meals"), 1);
  await denied(
    `INSERT INTO public.saved_meals(member_id,name,kind,items) VALUES ('${b}','Spoof','food','[{}]')`,
  );
  await as(b);
  eq(await count("public.saved_meals"), 0);
  await db.exec(`UPDATE public.saved_meals SET member_id='${b}' WHERE member_id='${a}'`);
  eq(await count("public.saved_meals"), 0);
  await as(a);
  eq(await count("public.pods"), 1); // Regression: no recursive pod policy.
  await db.exec(
    `INSERT INTO public.workout_sessions(id,member_id,title) VALUES ('${session}','${a}','Leg Day')`,
  );
  const exercise = (await db.query("SELECT id FROM public.exercises LIMIT 1")).rows[0].id;
  await db.exec(
    `INSERT INTO public.set_logs(session_id,member_id,exercise_id,set_number,reps,weight_kg) VALUES ('${session}','${a}','${exercise}',1,5,100); UPDATE public.workout_sessions SET finished_at=now() WHERE id='${session}'`,
  );
  eq(await count("public.pod_activity"), 1);
  eq(Number((await db.query("SELECT xp FROM public.member_xp_totals")).rows[0].xp), 4000); // 3500 workout + 500 first-workout badge.
  // The debrief's exact XP: events sharing the workout event's created_at (one transaction).
  const finish = (
    await db.query(
      `SELECT created_at FROM public.xp_events WHERE member_id='${a}' AND source='workout' AND source_ref='${session}'`,
    )
  ).rows[0].created_at;
  eq(
    (
      await db.query(
        `SELECT source, amount FROM public.xp_events WHERE member_id='${a}' AND created_at=$1 ORDER BY id`,
        [finish],
      )
    ).rows
      .map((r) => `${r.source}:${r.amount}`)
      .join(","),
    "workout:3500,badge:500",
  );
  await db.exec(`UPDATE public.workout_sessions SET notes='Changed note' WHERE id='${session}'`);
  eq(await count("public.pod_activity"), 1);
  await denied(
    `INSERT INTO public.pod_activity(pod_id,member_id,display_name,title,xp,event_id) VALUES ('${pod}','${a}','fake','fake',500,1)`,
  );
  await as(b);
  eq(await count("public.pod_activity"), 1);
  eq(await count("public.pod_leaderboard"), 1);
  await as(outsider);
  eq(await count("public.pod_activity"), 0);
  eq(await count("public.pod_leaderboard"), 0);
  await as(a);
  await db.exec(`UPDATE public.profiles SET pod_feed_opt_in=false WHERE id='${a}'`);
  await as(b);
  eq(await count("public.pod_activity"), 0);
  await db.exec(`RESET ROLE; DELETE FROM public.pod_members WHERE member_id='${b}';`);
  await as(b);
  eq(await count("public.pod_leaderboard"), 0);

  // Weekly quests pay once from durable credits, starting the Monday after release.
  await as(a);
  const quests = async () =>
    (await db.query("SELECT quest,progress,goal,xp,awarded,pays FROM public.my_weekly_quests()"))
      .rows;
  eq(
    (await quests()).map((q) => [q.quest, q.progress, q.goal, q.xp, q.awarded, q.pays]),
    [
      ["workouts", 1, 3, 250, false, false],
      ["nutrition", 0, 5, 250, false, false],
      ["body", 0, 1, 250, false, false],
      ["week", 0, 3, 750, false, false],
    ],
  );
  const questXp = async (member) =>
    Number(
      (
        await db.query(
          `SELECT coalesce(sum(amount),0) AS n FROM public.xp_events WHERE member_id='${member}' AND source IN ('quest','quest_week')`,
        )
      ).rows[0].n,
    );
  const board = async () =>
    Number(
      (
        await db.query(
          `SELECT coalesce(sum(xp),0) AS n FROM public.leaderboard_weekly WHERE member_id='${a}'`,
        )
      ).rows[0].n,
    );
  const credit = (member, kind, sql) =>
    db.exec(`RESET ROLE; INSERT INTO private.xp_activity_credits
      SELECT '${member}','${kind}',d FROM (${sql}) s(d) ON CONFLICT DO NOTHING;`);
  const thisWeek = "date_trunc('week',(now() AT TIME ZONE 'Africa/Cairo')::date)::date";
  const paidWeek = "(SELECT quest_effective_from FROM public.xp_rules)";
  // A full week before the start date earns nothing extra.
  await credit(a, "workout", `SELECT ${thisWeek}+n FROM generate_series(0,2) n`);
  eq(await questXp(a), 0);
  const boardBefore = await board();
  await credit(a, "workout", `SELECT ${paidWeek}+n FROM generate_series(0,1) n`);
  eq(await questXp(a), 0);
  await credit(a, "workout", `SELECT ${paidWeek}+2`);
  eq(await questXp(a), 250);
  await credit(a, "workout", `SELECT ${paidWeek}+3`);
  eq(await questXp(a), 250);
  await credit(a, "nutrition_day", `SELECT ${paidWeek}+n FROM generate_series(0,4) n`);
  eq(await questXp(a), 500);
  // Body credits sit on the week's Monday; the third quest also completes the campaign.
  await credit(a, "body_check", `SELECT ${paidWeek}`);
  eq(await questXp(a), 1500);
  await credit(a, "nutrition_day", `SELECT ${paidWeek}+6`);
  await credit(a, "workout", `SELECT ${paidWeek}+7`); // Next week: one workout, no quest.
  eq(await questXp(a), 1500);
  eq(await board(), boardBefore + 1500);
  await as(b);
  eq(
    (await quests()).every((q) => q.progress === 0 && !q.awarded),
    true,
  );
  await db.exec("RESET ROLE; SET ROLE anon");
  await denied("SELECT * FROM public.my_weekly_quests()", /permission/);

  // Badge progress: members read only their own credit counts, and can never change them.
  const credits = async () =>
    (
      await db.query(
        "SELECT member_id, kind, credits FROM public.member_activity_credits ORDER BY kind",
      )
    ).rows;
  await db.exec("RESET ROLE");
  const owned = (await credits()).filter((r) => r.member_id === a);
  await as(a);
  eq(await credits(), owned);
  eq(owned.find((r) => r.kind === "workout").credits > 0, true);
  await denied(`DELETE FROM private.xp_activity_credits WHERE member_id='${a}'`, /permission/);
  await denied(
    `INSERT INTO private.xp_activity_credits VALUES ('${a}','workout','2020-01-01')`,
    /permission/,
  );
  await as(outsider);
  eq(await credits(), []);
  await db.exec("RESET ROLE; SET ROLE anon");
  await denied("SELECT * FROM public.member_activity_credits", /permission/);

  // Two monthly shields are enforced in the database, not by the UI counter.
  // Seed historical consumption as the owner to test month-cap behavior.
  const day = (await db.query("SELECT (now() AT TIME ZONE 'Africa/Cairo')::date::text AS day"))
    .rows[0].day;
  // Pick a permitted day with a preceding day in the same month, including Nov 1/2.
  const protectedDay = (
    await db.query(
      `SELECT (CASE WHEN extract(day FROM '${day}'::date)=2 THEN '${day}'::date ELSE '${day}'::date-1 END)::text AS day`,
    )
  ).rows[0].day;
  const monthBoundary = day.slice(0, 7) !== protectedDay.slice(0, 7);
  const cappedDay = monthBoundary ? protectedDay : day;
  await db.exec(`RESET ROLE; ALTER TABLE public.streak_shields DISABLE TRIGGER validate_streak_shield;
    INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${b}', date_trunc('month', '${protectedDay}'::date)::date - interval '1 month'),('${b}', '${protectedDay}'::date - 1);
    ALTER TABLE public.streak_shields ENABLE TRIGGER validate_streak_shield;`);
  await as(b);
  await db.exec(
    `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${b}', '${protectedDay}')`,
  );
  eq(await count("public.streak_shields"), 3);
  await denied(
    `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${b}','${cappedDay}')`,
    /monthly/,
  );
  if (monthBoundary) {
    await db.exec(
      `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${b}','${day}')`,
    );
    eq(await count("public.streak_shields"), 4);
  }
  await denied(
    `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${b}','${day}'::date + 1)`,
  );
  await denied(`DELETE FROM public.streak_shields WHERE member_id='${b}'`);
  await denied(`INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${a}','${day}')`);
  await as(outsider);
  eq(await count("public.streak_shields"), 0);
  await denied(
    `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${outsider}','${day}')`,
    /existing streak/,
  );
  // Imported history is not streak activity (member_activity_days), so it cannot start one.
  await db.exec(`RESET ROLE; ALTER TABLE public.workout_sessions DISABLE TRIGGER USER;
    INSERT INTO public.workout_sessions(member_id,title,origin,started_at,finished_at)
    VALUES ('${outsider}','Imported','import',('${day}'::date - 1 + time '12:00') AT TIME ZONE 'Africa/Cairo',('${day}'::date - 1 + time '13:00') AT TIME ZONE 'Africa/Cairo');
    ALTER TABLE public.workout_sessions ENABLE TRIGGER USER;`);
  await as(outsider);
  eq(await count("public.member_activity_days"), 0);
  await denied(
    `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${outsider}','${day}')`,
    /existing streak/,
  );
  // Planned rest days count (decision 3): day 1 and 3 train, day 2 (yesterday) rests.
  const restProgram = "00000000-0000-4000-8000-000000000040";
  const restVersion = "00000000-0000-4000-8000-000000000041";
  const restAssignment = "00000000-0000-4000-8000-000000000042";
  await db.exec(`RESET ROLE;
    ALTER TABLE public.programs DISABLE TRIGGER USER; ALTER TABLE public.program_versions DISABLE TRIGGER USER; ALTER TABLE public.program_assignments DISABLE TRIGGER USER;
    INSERT INTO public.programs(id,name) VALUES ('${restProgram}','Rest plan');
    INSERT INTO public.program_versions(id,program_id,version,name,weeks,items) VALUES ('${restVersion}','${restProgram}',1,'Rest plan',1,
      '[{"week":1,"day":1,"exercise_id":"x"},{"week":1,"day":3,"exercise_id":"x"}]');
    INSERT INTO public.program_assignments(id,program_id,member_id,program_version_id,active) VALUES ('${restAssignment}','${restProgram}','${outsider}','${restVersion}',true);
    ALTER TABLE public.programs ENABLE TRIGGER USER; ALTER TABLE public.program_versions ENABLE TRIGGER USER; ALTER TABLE public.program_assignments ENABLE TRIGGER USER;
    INSERT INTO public.program_schedules(assignment_id,member_id,mode,start_date) VALUES ('${restAssignment}','${outsider}','calendar','${day}'::date - 2);`);
  await as(outsider);
  eq(
    (await db.query("SELECT activity_date::text AS d FROM public.member_activity_days")).rows
      .map((r) => r.d)
      .join(),
    (await db.query(`SELECT ('${day}'::date - 1)::text AS d`)).rows[0].d,
  );
  // No shield on a rest day; a shield may continue from one.
  await denied(
    `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${outsider}','${day}'::date - 1)`,
    /already has activity/,
  );
  await db.exec(
    `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${outsider}','${day}')`,
  );
  // Only an active calendar assignment counts; a rotation or ended program has no rest days.
  await db.exec(
    `RESET ROLE; DELETE FROM public.streak_shields WHERE member_id='${outsider}'; UPDATE public.program_schedules SET mode='rotation' WHERE assignment_id='${restAssignment}'`,
  );
  await as(outsider);
  eq(await count("public.member_activity_days"), 0);
  await db.exec(
    `RESET ROLE; UPDATE public.program_schedules SET mode='calendar' WHERE assignment_id='${restAssignment}'; UPDATE public.program_assignments SET active=false WHERE id='${restAssignment}'`,
  );
  await as(outsider);
  eq(await count("public.member_activity_days"), 0);
  // Without a program, a week with a workout gets up to 3 automatic rest days (the earliest
  // empty days up to today). Workout on this week's Monday.
  const dow = (
    await db.query(`SELECT '${day}'::date - date_trunc('week','${day}'::date)::date AS n`)
  ).rows[0].n;
  await db.exec(`RESET ROLE; ALTER TABLE public.workout_sessions DISABLE TRIGGER USER;
    INSERT INTO public.workout_sessions(member_id,title,origin,started_at,finished_at)
    VALUES ('${outsider}','Monday','native',(date_trunc('week','${day}'::date)::date + time '12:00') AT TIME ZONE 'Africa/Cairo',(date_trunc('week','${day}'::date)::date + time '13:00') AT TIME ZONE 'Africa/Cairo');
    ALTER TABLE public.workout_sessions ENABLE TRIGGER USER;`);
  await as(outsider);
  eq(await count("public.member_activity_days"), 1 + Math.min(3, dow));
  if (dow >= 1 && dow <= 3)
    await denied(
      `INSERT INTO public.streak_shields(member_id,shield_date) VALUES ('${outsider}','${day}')`,
      /already has activity/,
    );
  // An active rotation program (no dates) keeps automatic rest days.
  await db.exec(
    `RESET ROLE; UPDATE public.program_schedules SET mode='rotation' WHERE assignment_id='${restAssignment}'; UPDATE public.program_assignments SET active=true WHERE id='${restAssignment}'`,
  );
  await as(outsider);
  eq(await count("public.member_activity_days"), 1 + Math.min(3, dow));
  // The coach's rest days per week replace the default 3 for a rotation program.
  const restDays = async (value) =>
    db.exec(`RESET ROLE; ALTER TABLE public.program_versions DISABLE TRIGGER immutable_program_version;
      UPDATE public.program_versions SET rest_days_per_week=${value} WHERE id=(SELECT program_version_id FROM public.program_assignments WHERE id='${restAssignment}');
      ALTER TABLE public.program_versions ENABLE TRIGGER immutable_program_version;`);
  await restDays(1);
  await as(outsider);
  eq(await count("public.member_activity_days"), 1 + Math.min(1, dow));
  await restDays(0);
  await as(outsider);
  eq(await count("public.member_activity_days"), 1);
  await restDays("NULL");
  // An active calendar program uses its planned rest day (yesterday) instead.
  await db.exec(
    `RESET ROLE; UPDATE public.program_schedules SET mode='calendar' WHERE assignment_id='${restAssignment}'`,
  );
  await as(outsider);
  eq(await count("public.member_activity_days"), dow === 1 ? 1 : 2);
  await db.exec(
    `RESET ROLE; UPDATE public.program_assignments SET active=false WHERE id='${restAssignment}'; DELETE FROM public.workout_sessions WHERE member_id='${outsider}' AND origin='native'`,
  );
  await as(outsider);
  eq(await count("public.member_activity_days"), 0);

  // One pending claim per task: a double submit cannot be approved twice.
  const task = "00000000-0000-4000-8000-000000000030";
  await db.exec(
    `RESET ROLE; INSERT INTO public.pv_tasks(id,title_en,points) VALUES ('${task}','Check-in',10);`,
  );
  await as(b);
  await db.exec(`INSERT INTO public.pv_claims(task_id,member_id) VALUES ('${task}','${b}')`);
  await denied(
    `INSERT INTO public.pv_claims(task_id,member_id) VALUES ('${task}','${b}')`,
    /pv_claims_one_pending/,
  );
  await denied(
    `INSERT INTO public.pv_claims(task_id,member_id,note) VALUES ('${task}','${b}',repeat('x',501))`,
    /pv_claims_note_length|pv_claims_one_pending/,
  );

  await db.exec(
    `RESET ROLE; INSERT INTO public.user_roles(user_id,role) VALUES ('${a}','super_admin'); SELECT set_config('request.jwt.claim.sub','${a}',false); UPDATE public.profiles SET access_active=false WHERE id='${b}'`,
  );
  await as(b);
  await denied(
    `INSERT INTO public.saved_meals(member_id,name,kind,items) VALUES ('${b}','Paused','food','[{}]')`,
  );
  // Paused members earn no quest rewards, even if a credit is written for them.
  await credit(
    b,
    "workout",
    "SELECT (SELECT quest_effective_from FROM public.xp_rules)+n FROM generate_series(0,2) n",
  );
  eq(await questXp(b), 0);
  const flags = await db.query(
    "SELECT relname,relrowsecurity FROM pg_class WHERE relname IN ('saved_meals','streak_shields','pod_activity')",
  );
  eq(
    flags.rows.every((r) => r.relrowsecurity),
    true,
  );
  console.log(
    `All ${files.length} migrations applied in isolated Postgres; ${checks} access, XP, privacy, and shield assertions passed.`,
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
