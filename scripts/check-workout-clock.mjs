import assert from "node:assert/strict";
import { createTestDatabase } from "./test-database.mjs";

// A phone clock running ahead must not cost the member their workout XP.
const db = await createTestDatabase();
const member = "00000000-0000-4000-8000-000000000001";
const session = "00000000-0000-4000-8000-000000000002";
const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];

try {
  await db.exec(`ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created;
    INSERT INTO auth.users(id,email) VALUES('${member}','clock@test.invalid');
    INSERT INTO public.profiles(id,display_name) VALUES('${member}','Clock');
    INSERT INTO public.user_roles(user_id,role) VALUES('${member}','member');
    INSERT INTO public.workout_sessions(id,member_id,title,started_at,origin)
      VALUES('${session}','${member}','Skewed',now()+interval '5 seconds','native');
    INSERT INTO public.set_logs(session_id,member_id,exercise_id,set_number,reps,weight_kg)
      SELECT '${session}','${member}',id,1,8,40 FROM public.exercises LIMIT 1;`);
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub','${member}',false); SET ROLE authenticated;
    UPDATE public.workout_sessions SET finished_at=now()+interval '6 seconds' WHERE id='${session}';
    RESET ROLE;`);
  assert.equal(
    await scalar(
      "SELECT finished_at<=now() AND started_at<=finished_at FROM public.workout_sessions WHERE id=$1",
      [session],
    ),
    true,
  );
  assert.equal(
    await scalar(
      "SELECT count(*)::int FROM public.xp_events WHERE source='workout' AND source_ref=$1",
      [session],
    ),
    1,
  );
  console.log("Workout clock checks passed: 2");
} finally {
  await db.close();
}
