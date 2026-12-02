import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createTestDatabase } from "./test-database.mjs";
const db = await createTestDatabase();
const a = randomUUID(),
  b = randomUUID(),
  admin = randomUUID(),
  photo = randomUUID(),
  otherPhoto = randomUUID();
let checks = 0;
const eq = (value, expected) => {
  assert.deepEqual(value, expected);
  checks++;
};
const deny = async (sql) => {
  await assert.rejects(db.exec(sql), /permission|policy|Remove the stored file/i);
  checks++;
};
const as = async (id) =>
  db.exec(
    `RESET ROLE; SELECT set_config('request.jwt.claim.sub','${id}',false); SET ROLE authenticated;`,
  );
try {
  await db.exec(`ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created;
    INSERT INTO auth.users(id) VALUES ('${a}'),('${b}'),('${admin}');
    INSERT INTO public.profiles(id) VALUES ('${a}'),('${b}'),('${admin}');
    INSERT INTO public.user_roles(user_id,role) VALUES ('${admin}','super_admin');`);
  await as(a);
  // Simulated Storage metadata in isolated WASM; real file operations use Storage API only.
  await db.exec(
    `INSERT INTO storage.objects(bucket_id,name) VALUES ('progress-photos','${a}/photo.gif')`,
  );
  await db.exec(
    `INSERT INTO public.progress_photos(id,member_id,path) VALUES ('${photo}','${a}','${a}/photo.gif')`,
  );
  await deny(`DELETE FROM public.progress_photos WHERE id='${photo}'`);
  await as(b);
  await db.exec(
    `INSERT INTO public.progress_photos(id,member_id,path) VALUES ('${otherPhoto}','${b}','${b}/other.jpg')`,
  );
  await as(a);
  await db.exec(
    `INSERT INTO public.photo_deletion_queue(photo_id,member_id,path) VALUES ('${photo}','${a}','${a}/photo.gif') ON CONFLICT DO NOTHING`,
  );
  await db.exec(
    `INSERT INTO public.photo_deletion_queue(photo_id,member_id,path) VALUES ('${photo}','${a}','${a}/photo.gif') ON CONFLICT DO NOTHING`,
  );
  eq((await db.query("SELECT * FROM public.photo_deletion_queue")).rows.length, 1);
  await deny(
    `INSERT INTO public.photo_deletion_queue(photo_id,member_id,path) VALUES ('${otherPhoto}','${a}','${a}/fake.jpg')`,
  );
  await deny(
    `INSERT INTO public.photo_deletion_queue(photo_id,member_id,path) VALUES ('${otherPhoto}','${b}','${b}/other.jpg')`,
  );
  await deny(`UPDATE public.photo_deletion_queue SET path='${a}/wrong.jpg'`);
  await deny("DELETE FROM public.photo_deletion_queue");
  await as(b);
  eq((await db.query("SELECT * FROM public.photo_deletion_queue")).rows.length, 0);
  await as(admin);
  await db.exec(`UPDATE public.profiles SET access_active=false WHERE id='${a}'`);
  await as(a);
  eq((await db.query("SELECT * FROM public.photo_deletion_queue")).rows.length, 1);
  await deny(`DELETE FROM public.progress_photos WHERE id='${photo}'`);
  await db.exec(
    `DELETE FROM storage.objects WHERE bucket_id='progress-photos' AND name='${a}/photo.gif'`,
  );
  await db.exec(`DELETE FROM public.progress_photos WHERE id='${photo}'`);
  eq((await db.query("SELECT * FROM public.photo_deletion_queue")).rows.length, 0);
  await db.exec("RESET ROLE; SET ROLE anon");
  await deny("SELECT * FROM public.photo_deletion_queue");
  await db.exec("RESET ROLE");
  const bucket = (
    await db.query(
      "SELECT public,allowed_mime_types FROM storage.buckets WHERE id='progress-photos'",
    )
  ).rows[0];
  eq(bucket.public, false);
  eq(bucket.allowed_mime_types, ["image/*"]);
  eq(
    (
      await db.query(
        "SELECT has_function_privilege('authenticated','private.require_photo_file_removed()','EXECUTE') AS allowed",
      )
    ).rows[0].allowed,
    false,
  );
  eq(
    (
      await db.query(
        "SELECT relrowsecurity FROM pg_class WHERE oid='public.photo_deletion_queue'::regclass",
      )
    ).rows[0].relrowsecurity,
    true,
  );
  // Roadmap 2.4: claim photo proof (owner + admins, removable 30 days after the decision) and reward images.
  const c = randomUUID(),
    d = randomUUID(),
    task = randomUUID(),
    claim = randomUUID(),
    reward = randomUUID();
  const proof = `${c}/${claim}.jpg`;
  const fails = async (sql) => {
    await assert.rejects(db.exec(sql));
    checks++;
  };
  const rows = async (sql) => (await db.query(sql)).rows.length;
  await db.exec("RESET ROLE; ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created");
  await db.exec(
    `INSERT INTO auth.users(id) VALUES ('${c}'),('${d}'); INSERT INTO public.profiles(id) VALUES ('${c}'),('${d}')`,
  );
  await db.exec("ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created");
  await as(admin);
  await db.exec(
    `INSERT INTO public.pv_tasks(id,title_en,points,created_by) VALUES ('${task}','Proof task',50,'${admin}')`,
  );
  await as(c);
  await db.exec(
    `INSERT INTO public.pv_claims(id,task_id,member_id,note) VALUES ('${claim}','${task}','${c}','With photo')`,
  );
  await fails(
    `INSERT INTO public.pv_claim_photos(claim_id,member_id,path) VALUES ('${claim}','${c}','${c}/other.jpg')`,
  );
  await fails(`INSERT INTO storage.objects(bucket_id,name) VALUES ('pv-claim-photos','${proof}')`);
  await as(d);
  await fails(
    `INSERT INTO public.pv_claim_photos(claim_id,member_id,path) VALUES ('${claim}','${d}','${d}/${claim}.jpg')`,
  );
  await as(c);
  await db.exec(
    `INSERT INTO public.pv_claim_photos(claim_id,member_id,path) VALUES ('${claim}','${c}','${proof}')`,
  );
  await db.exec(
    `INSERT INTO storage.objects(bucket_id,name) VALUES ('pv-claim-photos','${proof}')`,
  );
  eq(await rows(`SELECT 1 FROM storage.objects WHERE name='${proof}'`), 1);
  eq(await rows(`DELETE FROM public.pv_claim_photos WHERE claim_id='${claim}' RETURNING 1`), 0);
  await as(d);
  eq(await rows(`SELECT 1 FROM public.pv_claim_photos WHERE claim_id='${claim}'`), 0);
  eq(await rows(`SELECT 1 FROM storage.objects WHERE name='${proof}'`), 0);
  await fails(
    `INSERT INTO storage.objects(bucket_id,name) VALUES ('pv-claim-photos','${d}/${randomUUID()}.jpg')`,
  );
  await as(admin);
  eq(await rows(`SELECT 1 FROM storage.objects WHERE name='${proof}'`), 1);
  await db.exec(`UPDATE public.pv_claims SET status='approved' WHERE id='${claim}'`);
  // Decided today: not removable yet.
  eq(await rows(`DELETE FROM storage.objects WHERE name='${proof}' RETURNING 1`), 0);
  await db.exec(`RESET ROLE; ALTER TABLE public.pv_claims DISABLE TRIGGER USER;
    UPDATE public.pv_claims SET reviewed_at=now()-interval '31 days' WHERE id='${claim}';
    ALTER TABLE public.pv_claims ENABLE TRIGGER USER;`);
  await as(c);
  eq(await rows(`DELETE FROM storage.objects WHERE name='${proof}' RETURNING 1`), 0);
  await as(admin);
  // A record whose file is still stored is skipped, not failed, so one file never stalls a batch.
  eq(await rows(`DELETE FROM public.pv_claim_photos WHERE claim_id='${claim}' RETURNING 1`), 0);
  // Deleting a claim (or member) cascades; that is refused while the file is stored.
  const pending = randomUUID(),
    pendingProof = `${c}/${pending}.jpg`;
  await as(c);
  await db.exec(
    `INSERT INTO public.pv_claims(id,task_id,member_id) VALUES ('${pending}','${task}','${c}')`,
  );
  await db.exec(
    `INSERT INTO public.pv_claim_photos(claim_id,member_id,path) VALUES ('${pending}','${c}','${pendingProof}')`,
  );
  await db.exec(
    `INSERT INTO storage.objects(bucket_id,name) VALUES ('pv-claim-photos','${pendingProof}')`,
  );
  await db.exec("RESET ROLE");
  await assert.rejects(
    db.exec(`DELETE FROM public.pv_claims WHERE id='${pending}'`),
    /claim photo files/,
  );
  checks++;
  await db.exec(`DELETE FROM storage.objects WHERE name='${pendingProof}'`);
  eq(await rows(`DELETE FROM public.pv_claims WHERE id='${pending}' RETURNING 1`), 1);
  eq(await rows(`SELECT 1 FROM public.pv_claim_photos WHERE claim_id='${pending}'`), 0);
  await as(admin);
  eq(await rows(`DELETE FROM storage.objects WHERE name='${proof}' RETURNING 1`), 1);
  eq(await rows(`DELETE FROM public.pv_claim_photos WHERE claim_id='${claim}' RETURNING 1`), 1);
  await db.exec(
    `INSERT INTO public.rewards(id,title_en,cost_pv,created_by) VALUES ('${reward}','Shaker',100,'${admin}')`,
  );
  await db.exec(
    `UPDATE public.rewards SET image_path='${reward}/${randomUUID()}.jpg' WHERE id='${reward}'`,
  );
  await fails(`UPDATE public.rewards SET image_path='${randomUUID()}/x.jpg' WHERE id='${reward}'`);
  await fails(`UPDATE public.rewards SET description=repeat('x',501) WHERE id='${reward}'`);
  await db.exec(
    `INSERT INTO storage.objects(bucket_id,name) VALUES ('reward-images','${reward}/${randomUUID()}.jpg')`,
  );
  await as(c);
  await fails(
    `INSERT INTO storage.objects(bucket_id,name) VALUES ('reward-images','${reward}/${randomUUID()}.jpg')`,
  );
  eq(await rows(`DELETE FROM storage.objects WHERE bucket_id='reward-images' RETURNING 1`), 0);
  await db.exec("RESET ROLE");
  eq(
    (
      await db.query(
        "SELECT id,public FROM storage.buckets WHERE id IN ('pv-claim-photos','reward-images') ORDER BY id",
      )
    ).rows,
    [
      { id: "pv-claim-photos", public: false },
      { id: "reward-images", public: true },
    ],
  );
  eq(
    (
      await db.query(
        "SELECT has_function_privilege('authenticated','private.require_claim_photo_removed()','EXECUTE') AS allowed",
      )
    ).rows[0].allowed,
    false,
  );
  console.log(
    `${checks} photo privacy assertions passed: ownership, immutable retry records, paused deletion, cascade cleanup, private image bucket, claim photo proof and reward images.`,
  );
} finally {
  await db.close();
}
