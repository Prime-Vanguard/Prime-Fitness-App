import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createTestDatabase } from "./test-database.mjs";

// Cardio days and finished friend challenges earn XP once, within their limits.
const db = await createTestDatabase();
const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const xp = (member, source) =>
  scalar(
    "SELECT coalesce(sum(amount),0)::int FROM public.xp_events WHERE member_id=$1 AND source=$2",
    [member, source],
  );
const today = await scalar("SELECT ((now() AT TIME ZONE 'Africa/Cairo')::date)::text");
let checks = 0;
const eq = async (actual, expected, label) => {
  assert.equal(await actual, expected, label);
  checks++;
};
async function newMember(name) {
  const id = randomUUID();
  await db.exec(`INSERT INTO auth.users(id,email) VALUES('${id}','${name}@test.invalid');
    INSERT INTO public.profiles(id,display_name) VALUES('${id}','${name}');
    INSERT INTO public.user_roles(user_id,role) VALUES('${id}','member');
    INSERT INTO public.social_accounts(member_id,sharing) VALUES('${id}',true)
      ON CONFLICT (member_id) DO UPDATE SET sharing=true;`);
  return id;
}
async function cardio(member, seconds, extra = {}) {
  const id = randomUUID();
  await db.query(
    `INSERT INTO public.cardio_logs(id,member_id,activity,log_date,duration_seconds,intervals)
     VALUES($1,$2,$3,$4,$5,$6)`,
    [id, member, extra.activity ?? "run", extra.day ?? today, seconds, extra.intervals ?? null],
  );
  return id;
}
async function challenge(owner, members, { goal, from = -7, to = -1 }) {
  const id = randomUUID();
  await db.exec(`INSERT INTO public.friend_challenges(id,owner_id,title,metric,goal,starts_on,ends_on)
    VALUES('${id}','${owner}','Test','cardio_minutes',${goal},
      '${today}'::date+${from},'${today}'::date+${to});
    INSERT INTO public.challenge_members VALUES ${[owner, ...members]
      .map((m) => `('${id}','${m}','accepted')`)
      .join(",")};`);
  return id;
}
// Opening Social settles the member's ended challenges.
async function openSocial(member) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub','${member}',false); SET ROLE authenticated;
    SELECT public.social_action('state'); RESET ROLE;`);
}
const ago = (days) => scalar(`SELECT ('${today}'::date-${days})::text`);

try {
  await db.exec(
    "ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created; UPDATE public.training_rollout SET enabled=true",
  );
  const runner = await newMember("Runner");
  const rules = (await db.query("SELECT cardio_xp,challenge_xp FROM public.xp_rules")).rows[0];

  // Two short sessions add up to the 15-minute minimum; edits and repeats pay nothing more.
  const first = await cardio(runner, 600);
  await eq(xp(runner, "cardio"), 0, "10 minutes earns nothing");
  await cardio(runner, 600);
  await eq(xp(runner, "cardio"), rules.cardio_xp, "20 minutes in a day earns cardio XP");
  await db.exec(`UPDATE public.cardio_logs SET duration_seconds=1800 WHERE id='${first}'`);
  await db.exec(`UPDATE public.cardio_logs SET deleted_at=now() WHERE member_id='${runner}'`);
  await cardio(runner, 1200);
  await eq(xp(runner, "cardio"), rules.cardio_xp, "one cardio award per day");

  // HIIT counts work time only, and a malformed interval never blocks the save.
  const hiit = await newMember("Hiit");
  await cardio(hiit, 1500, { activity: "hiit", intervals: { work: 20, rest: 10, rounds: 8 } });
  await cardio(hiit, 600, { activity: "hiit", intervals: { work: "x", rounds: 8 } });
  await eq(xp(hiit, "cardio"), 0, "HIIT rest time does not count");

  // Days before the release earn nothing.
  const late = await newMember("Late");
  await cardio(late, 1800, {
    day: await scalar(`SELECT ('${today}'::date-1)::text`),
  });
  await eq(xp(late, "cardio"), 0, "days before release earn nothing");

  // The weekly cap stops cardio XP after five rewarded days.
  const capped = await newMember("Capped");
  await db.exec(`INSERT INTO private.xp_activity_credits
    SELECT '${capped}','cardio',d FROM generate_series(date_trunc('week','${today}'::date)::date,
      date_trunc('week','${today}'::date)::date+6,'1 day') d
    WHERE d::date<>'${today}'::date LIMIT 5`);
  await cardio(capped, 1800);
  await eq(xp(capped, "cardio"), 0, "weekly cardio cap holds");

  // Pretend cardio XP started ten days ago, so ended challenges can be tested today.
  const view = await scalar("SELECT pg_get_viewdef('public.xp_rules')");
  await db.exec(
    "CREATE OR REPLACE VIEW public.xp_rules WITH (security_invoker = true) AS " +
      view.replace(
        /'\d{4}-\d{2}-\d{2}'::date AS cardio_effective_from/,
        `('${today}'::date-10) AS cardio_effective_from`,
      ),
  );
  const active = async (name, minutes, day = 2) => {
    const id = await newMember(name);
    if (minutes) await cardio(id, minutes * 60, { day: await ago(day) });
    return id;
  };

  // Members who took part are paid once the challenge has ended with its goal met.
  const a = await active("A", 90);
  const b = await active("B", 90);
  const rider = await active("Rider", 0);
  const team = await challenge(a, [b, rider], { goal: 180 });
  await eq(xp(a, "challenge"), 0, "nothing is paid before the member opens Social");
  await openSocial(a);
  await openSocial(b);
  await openSocial(rider);
  await eq(xp(a, "challenge"), rules.challenge_xp, "owner earns challenge XP");
  await eq(xp(b, "challenge"), rules.challenge_xp, "friend earns challenge XP");
  await eq(xp(rider, "challenge"), 0, "a member who logged nothing earns nothing");
  await eq(
    scalar(`SELECT status FROM public.friend_challenges WHERE id='${team}'`),
    "completed",
    "the challenge is marked completed",
  );
  await openSocial(a);
  await eq(xp(a, "challenge"), rules.challenge_xp, "a challenge pays once");
  await challenge(a, [b], { goal: 120 });
  await openSocial(a);
  await eq(xp(a, "challenge"), rules.challenge_xp, "one challenge award per week");

  // Easy, solo, short, unfinished and failed challenges pay nothing.
  const c = await active("C", 90);
  const d = await active("D", 90);
  await challenge(c, [d], { goal: 60 });
  await challenge(c, [], { goal: 60 });
  await challenge(c, [d], { goal: 120, from: -3 });
  await challenge(c, [d], { goal: 120, to: 0 });
  await challenge(c, [d], { goal: 1000 });
  await openSocial(c);
  await eq(xp(c, "challenge"), 0, "easy, solo, short, running and failed challenges earn nothing");

  // A met goal is frozen: a teammate leaving after the end can't take XP away.
  const g = await active("G", 90);
  const h = await active("H", 90);
  const frozen = await challenge(g, [h], { goal: 120 });
  await openSocial(g);
  await db.exec(
    `DELETE FROM public.challenge_members WHERE challenge_id='${frozen}' AND member_id='${g}'`,
  );
  await openSocial(h);
  await eq(xp(h, "challenge"), rules.challenge_xp, "a met goal stays met after a member leaves");

  // Members who open Social more than a week after the end are still paid.
  const i = await active("I", 90, 9);
  const j = await active("J", 90, 9);
  await challenge(i, [j], { goal: 120, from: -15, to: -9 });
  await openSocial(i);
  await eq(xp(i, "challenge"), rules.challenge_xp, "XP can be collected after the grace week");

  // Short real sessions count as taking part.
  const k = await active("K", 10);
  const lead = await active("Lead", 120);
  await challenge(lead, [k], { goal: 120 });
  await openSocial(k);
  await eq(xp(k, "challenge"), rules.challenge_xp, "a 10-minute session counts as taking part");

  // An award from last week doesn't use up this week's cap.
  const m = await active("M", 90);
  const n = await active("N", 90);
  await db.exec(`INSERT INTO public.xp_events(member_id,amount,source,source_ref,created_at)
    VALUES('${m}',1000,'challenge','old',now()-interval '8 days')`);
  await challenge(m, [n], { goal: 120 });
  await openSocial(m);
  await eq(xp(m, "challenge"), 2 * rules.challenge_xp, "last week's award doesn't block this week");

  // Members cannot run the award functions themselves.
  await db.exec(
    `SELECT set_config('request.jwt.claim.sub','${runner}',false); SET ROLE authenticated;`,
  );
  await assert.rejects(
    db.exec(`SELECT private.claim_activity_xp('${runner}','cardio','${today}','x')`),
    /permission/,
  );
  checks++;
  await db.exec("RESET ROLE");
  console.log(`Cardio and challenge XP checks passed: ${checks}`);
} finally {
  await db.close();
}
