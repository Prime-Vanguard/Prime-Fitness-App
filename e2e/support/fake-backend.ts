import { test, type BrowserContext } from "@playwright/test";
import { readFileSync } from "node:fs";

export const userId = "00000000-0000-4000-8000-000000000001";
export const exerciseId = "00000000-0000-4000-8000-000000000002";
export const secondExercise = "00000000-0000-4000-8000-000000000003";
export const user = {
  id: userId,
  aud: "authenticated",
  role: "authenticated",
  email: "athlete@test.invalid",
  app_metadata: { provider: "email" },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
export type Row = Record<string, unknown>;
export function postgrestLogic(row: Row, expression: string): boolean {
  const split = (value: string) => {
    let depth = 0,
      start = 0;
    const parts: string[] = [];
    for (let i = 0; i < value.length; i++) {
      if (value[i] === "(") depth++;
      if (value[i] === ")") depth--;
      if (value[i] === "," && !depth) {
        parts.push(value.slice(start, i));
        start = i + 1;
      }
    }
    return [...parts, value.slice(start)];
  };
  if (expression.startsWith("("))
    return split(expression.slice(1, -1)).some((part) => postgrestLogic(row, part));
  if (expression.startsWith("and("))
    return split(expression.slice(4, -1)).every((part) => postgrestLogic(row, part));
  const match = expression.match(/^(\w+)\.(is|gte|lte|lt)\.(.*)$/);
  if (!match) throw new Error(`Unsupported test filter: ${expression}`);
  const [, key, op, value] = match,
    actual = row[key!];
  if (op === "is") return value === "null" && actual == null;
  if (actual == null) return false;
  return op === "gte"
    ? String(actual) >= value!
    : op === "lte"
      ? String(actual) <= value!
      : String(actual) < value!;
}
export async function fakeBackend(
  context: BrowserContext,
  locale: "en" | "ar" = "en",
  authDays = 1,
) {
  const tables: Record<string, Row[]> = {
    profiles: [
      {
        ...user,
        display_name: "Test Athlete",
        access_active: true,
        onboarding_completed: true,
        locale,
        leaderboard_opt_in: true,
        pod_feed_opt_in: false,
        units: "metric",
        avatar_url: null,
      },
    ],
    user_roles: [{ role: "member" }],
    exercises: [
      {
        id: exerciseId,
        name_en: "Bench Press",
        name_ar: null,
        muscle: "chest",
        equipment: "barbell",
        active: true,
      },
      {
        id: secondExercise,
        name_en: "Barbell Row",
        name_ar: null,
        muscle: "back",
        equipment: "barbell",
        active: true,
      },
    ],
    level_thresholds: Array.from({ length: 100 }, (_, i) => ({
      level: i + 1,
      xp_required: Math.round(10000 * (i / 99) ** 1.8) * 100,
      provisional: false,
    })),
    xp_rules: [
      {
        policy_version: "million-xp-v1",
        level_100_xp: 1000000,
        workout_xp: 3500,
        workout_weekly_cap: 5,
        nutrition_day_xp: 650,
        body_week_xp: 600,
        offline_grace_days: 7,
        cardio_xp: 1500,
        cardio_min_minutes: 15,
        cardio_weekly_cap: 5,
        challenge_xp: 1000,
        challenge_min_days: 7,
        challenge_weekly_cap: 1,
      },
    ],
    member_xp_totals: [{ member_id: userId, xp: 300 }],
    workout_sessions: [],
    set_logs: [],
    saved_meals: [],
    food_logs: [],
    water_logs: [],
    nutrition_targets: [
      {
        member_id: userId,
        updated_at: "2026-10-29T00:00:00Z",
        calories: 2200,
        protein_g: 150,
        carbs_g: 250,
        fat_g: 70,
        water_ml: 2500,
      },
    ],
    pods: [{ id: "pod", name: "Test Pod" }],
    pod_leaderboard: [{ member_id: userId, xp: 50, display_name: "Test Athlete" }],
    pod_activity: [
      {
        id: 1,
        display_name: "Coach Tarek",
        member_id: "coach",
        pod_id: "pod",
        title: "Leg Day",
        xp: 50,
        created_at: new Date().toISOString(),
      },
    ],
    progress_photos: [
      {
        id: "photo1",
        member_id: userId,
        pose: "front",
        taken_on: "2026-08-01",
        created_at: "2026-08-01T12:00:00Z",
        path: "before.png",
      },
      {
        id: "photo2",
        member_id: userId,
        pose: "front",
        taken_on: "2026-10-01",
        created_at: "2026-10-01T12:00:00Z",
        path: "after.png",
      },
    ],
  };
  const mutationReceipts = new Map<string, Row>();
  tables.exercises = tables.exercises!.map((row) => ({
    aliases: [],
    equipment_tags: [],
    movement_pattern: null,
    logging_mode: "weighted_reps",
    load_convention: "external_total",
    guidance: {},
    media: null,
    editorial_status: "needs_review",
    instructions: null,
    media_url: null,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
    created_by: userId,
    ...row,
  }));
  const mutationTombstones = new Map<string, number>();
  const importFingerprints = new Set<string>();
  const importChunks = new Map<string, { batch: string; accepted: number; skipped: number }>();
  const url = readFileSync(".env", "utf8").match(/^VITE_SUPABASE_URL=["']?([^\r\n"']+)/m)?.[1];
  if (!url)
    throw new Error("A public Supabase URL is needed to locate the browser auth storage key.");
  const ref = new URL(url).hostname.split(".")[0];
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      role: "authenticated",
      aud: "authenticated",
      // Clock-travel cases opt in to a longer synthetic session. Production auth
      // and the default fixture lifetime remain unchanged.
      exp: Math.floor(Date.now() / 1000) + authDays * 86400,
    }),
  ).toString("base64url");
  await context.addInitScript(
    ({ key, value, locale }) => {
      localStorage.setItem("pf-locale", locale);
      localStorage.setItem(key, value);
    },
    {
      key: `sb-${ref}-auth-token`,
      locale,
      value: JSON.stringify({
        access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.test`,
        refresh_token: "test",
        expires_in: authDays * 86400,
        expires_at: Math.floor(Date.now() / 1000) + authDays * 86400,
        token_type: "bearer",
        user,
      }),
    },
  );
  await context.route("**/auth/v1/**", async (route) => {
    await route.fulfill({ json: user });
  });
  await context.route("**/storage/v1/**", async (route) => {
    if (
      route.request().method() === "GET" &&
      route.request().url().includes("/object/public/test/")
    )
      return route.fulfill({
        contentType: "image/gif",
        body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"),
      });
    if (route.request().method() === "POST" && route.request().url().includes("/object/sign/")) {
      const { paths } = route.request().postDataJSON();
      if (Array.isArray(paths))
        return route.fulfill({
          json: paths.map((path) => ({
            path,
            signedURL: `/object/public/test/${encodeURIComponent(String(path))}`,
          })),
        });
    }
    await route.fulfill({
      json: [
        { path: "before.png", signedURL: "/object/public/test/before.png" },
        { path: "after.png", signedURL: "/object/public/test/after.png" },
      ],
    });
  });
  let loseNextSetResponse = false;
  let loseNextFoodResponse = false;
  let loseNextWaterResponse = false;
  let loseNextBodyResponse = false;
  let loseImportAfter = 0;
  let setPosts = 0;
  await context.route("**/rest/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    const table = url.pathname.split("/").pop()!;
    if (table === "my_weekly_quests") return route.fulfill({ json: tables.my_weekly_quests ?? [] });
    if (table === "get_training_features")
      return route.fulfill({
        json: {
          guidance: false,
          logging: false,
          progression: false,
          scheduling: false,
          imports: false,
          offline: false,
          food_scanning: false,
          cardio: false,
          social: false,
        },
      });
    if (table === "export_personal_data") {
      const own = Object.fromEntries(
        [
          "workout_sessions",
          "set_logs",
          "food_logs",
          "water_logs",
          "body_measurements",
          "saved_meals",
          "progress_photos",
        ].map((t) => [t, tables[t] ?? []]),
      );
      return void (await route.fulfill({
        json: { ...own, profile: tables.profiles![0], xp_events: [], user_roles: [] },
      }));
    }
    if (table === "apply_member_mutations") {
      const mutations = request.postDataJSON()._mutations as Row[];
      const conflicts: Row[] = [];
      for (const m of mutations) {
        if (mutationReceipts.has(String(m.id))) continue;
        const rows = tables[String(m.entity)] ?? [];
        const old = rows.find((r) => r.id === m.record_id);
        if (
          Number(old?.revision ?? mutationTombstones.get(`${m.entity}:${m.record_id}`) ?? 0) !==
          Number(m.base_revision)
        )
          conflicts.push({
            id: m.id,
            status: "conflict",
            record: old ?? null,
            revision: old?.revision ?? mutationTombstones.get(`${m.entity}:${m.record_id}`) ?? 0,
          });
      }
      if (conflicts.length) return void (await route.fulfill({ json: conflicts }));
      const result = mutations.map((m) => {
        const cached = mutationReceipts.get(String(m.id));
        if (cached) return { ...cached, status: "already_applied" };
        const rows = tables[String(m.entity)] ?? (tables[String(m.entity)] = []);
        const index = rows.findIndex((r) => r.id === m.record_id);
        const record = {
          ...(m.payload as Row),
          id: m.record_id,
          member_id: userId,
          revision: Number(m.base_revision) + 1,
          created_at: new Date().toISOString(),
        };
        if (index >= 0) rows.splice(index, 1);
        if (m.op !== "delete") rows.push(record);
        else mutationTombstones.set(`${m.entity}:${m.record_id}`, record.revision);
        const receipt = {
          id: m.id,
          status: "applied",
          record: m.op === "delete" ? null : record,
          revision: record.revision,
        };
        mutationReceipts.set(String(m.id), receipt);
        return receipt;
      });
      return void (await route.fulfill({ json: result }));
    }
    if (table === "get_import_batch_outcome") {
      const body = request.postDataJSON(),
        chunks = [...importChunks.values()].filter((r) => r.batch === body._batch);
      return void (await route.fulfill({
        json: {
          accepted: chunks.reduce((n, c) => n + c.accepted, 0),
          skipped: chunks.reduce((n, c) => n + c.skipped, 0),
          chunks: chunks.length,
        },
      }));
    }
    if (table === "commit_training_import") {
      const body = request.postDataJSON();
      const chunkKey = JSON.stringify([body._batch, body._workouts]);
      if (importChunks.has(chunkKey))
        return void (await route.fulfill({ json: importChunks.get(chunkKey) }));
      const batches = tables.import_batches ?? (tables.import_batches = []);
      if (!batches.some((b) => b.id === body._batch))
        batches.push({
          id: body._batch,
          member_id: userId,
          provider: body._provider,
          created_at: new Date().toISOString(),
        });
      let accepted = 0,
        skipped = 0;
      for (const w of body._workouts as Row[]) {
        const key = JSON.stringify(w.source_rows);
        if (importFingerprints.has(key)) {
          skipped++;
          continue;
        }
        importFingerprints.add(key);
        const id = crypto.randomUUID();
        tables.workout_sessions!.push({
          id,
          member_id: userId,
          title: w.title,
          started_at: w.started_at ?? `${w.activity_date}T00:00:00Z`,
          finished_at: w.finished_at ?? `${w.activity_date}T00:00:00Z`,
          origin: "import",
          activity_date: w.activity_date,
          import_batch_id: body._batch,
        });
        tables.set_logs!.push(
          ...(w.sets as Row[]).map((s) => ({ ...s, session_id: id, member_id: userId })),
        );
        accepted++;
      }
      importChunks.set(chunkKey, { batch: body._batch, accepted, skipped });
      if (loseImportAfter > 0 && --loseImportAfter === 0)
        return void (await route.abort("connectionfailed"));
      return void (await route.fulfill({ json: { accepted, skipped, batch_id: body._batch } }));
    }
    if (table === "restore_personal_data") {
      const data = request.postDataJSON()._data as Record<string, Row[]>;
      for (const t of [
        "workout_sessions",
        "set_logs",
        "food_logs",
        "water_logs",
        "body_measurements",
        "saved_meals",
        "progress_photos",
      ]) {
        const existing = tables[t] ?? (tables[t] = []);
        for (const row of data[t] ?? [])
          if (!existing.some((r) => r.id === row.id)) existing.push(row);
      }
      return void (await route.fulfill({ json: { inserted: {} } }));
    }
    const source = tables[table] ?? (tables[table] = []);
    const filter = (row: Row) =>
      [...url.searchParams].every(([key, value]) => {
        if (table === "set_logs" && key === "workout_sessions.finished_at")
          return tables.workout_sessions!.find((s) => s.id === row.session_id)?.finished_at != null;
        if (["select", "order", "limit", "offset", "on_conflict"].includes(key)) return true;
        if (key === "or") return postgrestLogic(row, value);
        if (value.startsWith("ilike.")) {
          const pattern = value.slice(6),
            escape = (char: string) => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          let expression = "^";
          for (let i = 0; i < pattern.length; i++) {
            const char = pattern[i]!;
            if (char === "\\" && i + 1 < pattern.length) expression += escape(pattern[++i]!);
            else
              expression += char === "%" || char === "*" ? ".*" : char === "_" ? "." : escape(char);
          }
          return new RegExp(expression + "$", "isu").test(String(row[key] ?? ""));
        }
        if (value.startsWith("eq.")) return String(row[key]) === value.slice(3);
        if (value.startsWith("neq.")) return String(row[key]) !== value.slice(4);
        if (value === "is.null") return row[key] == null;
        if (value === "not.is.null") return row[key] != null;
        // Numbers compare as numbers; dates and text compare as strings.
        const cmp = (v: string) =>
          typeof row[key] === "number"
            ? (row[key] as number) - Number(v)
            : String(row[key]) < v
              ? -1
              : String(row[key]) > v
                ? 1
                : 0;
        if (value.startsWith("gte.")) return cmp(value.slice(4)) >= 0;
        if (value.startsWith("gt.")) return cmp(value.slice(3)) > 0;
        if (value.startsWith("lte.")) return cmp(value.slice(4)) <= 0;
        if (value.startsWith("in.("))
          return value
            .slice(4, -1)
            .split(",")
            .map((v) => v.replace(/^"|"$/g, ""))
            .includes(String(row[key]));
        return true;
      });
    let result: Row[] = source.filter(filter);
    // Mirror the "leaderboard read" RLS policy: opted-in rows plus the member's own.
    if (table === "leaderboard_weekly")
      result = result.filter((row) => row.opted_in || row.member_id === userId);
    if (request.method() === "POST") {
      const body = request.postDataJSON() as Row | Row[];
      const incoming = Array.isArray(body) ? body : [body];
      if (
        ["food_logs", "water_logs", "body_measurements"].includes(table) &&
        incoming.some((row) => row.id && source.some((old) => old.id === row.id)) &&
        !request.headers()["prefer"]?.includes("resolution=merge-duplicates")
      )
        return void (await route.fulfill({
          status: 409,
          json: { code: "23505", message: "Duplicate entry" },
        }));
      result = incoming.map((row) => {
        if (table === "nutrition_targets") {
          const old = source.find((value) => value.member_id === row.member_id);
          if (old) {
            Object.assign(old, row);
            return old;
          }
        }
        const found =
          table === "photo_deletion_queue"
            ? source.find((x) => x.photo_id === row.photo_id)
            : row.id && source.find((x) => x.id === row.id);
        if (found) {
          if (request.headers()["prefer"]?.includes("resolution=merge-duplicates"))
            Object.assign(found, row);
          return found;
        }
        const value: Row = {
          id: crypto.randomUUID(),
          created_at: new Date().toISOString(),
          ...row,
        };
        if (table === "invites")
          Object.assign(value, {
            accepted_at: null,
            revoked_at: null,
            coach_id: null,
            pod_id: null,
            expires_at: new Date(Date.now() + 14 * 86400000).toISOString(),
            ...row,
          });
        if (table === "pv_tasks")
          Object.assign(value, { active: true, description: null, title_ar: null, ...row });
        if (table === "rewards")
          Object.assign(value, {
            active: true,
            description: null,
            title_ar: null,
            stock: null,
            updated_at: value.created_at,
            ...row,
          });
        if (table === "programs") Object.assign(value, { updated_at: value.created_at, ...row });
        if (table === "exercises")
          Object.assign(value, {
            active: true,
            aliases: [],
            equipment_tags: [],
            movement_pattern: null,
            logging_mode: "weighted_reps",
            load_convention: "external_total",
            guidance: {},
            media: null,
            editorial_status: "needs_review",
            updated_at: value.created_at,
            instructions: null,
            media_url: null,
            ...row,
          });
        if (
          ["food_logs", "water_logs", "training_policies"].includes(table) &&
          value["revision"] == null
        )
          value["revision"] = 1;
        source.push(value);
        return value;
      });
      if (table === "food_logs" && loseNextFoodResponse) {
        loseNextFoodResponse = false;
        return void (await route.abort("connectionfailed"));
      }
      if (table === "water_logs" && loseNextWaterResponse) {
        loseNextWaterResponse = false;
        return void (await route.abort("connectionfailed"));
      }
      if (table === "body_measurements" && loseNextBodyResponse) {
        loseNextBodyResponse = false;
        return void (await route.abort("connectionfailed"));
      }
      if (table === "set_logs") {
        setPosts++;
        if (loseNextSetResponse) {
          loseNextSetResponse = false;
          return void (await route.abort("connectionfailed"));
        }
      }
    } else if (request.method() === "PATCH") {
      if (
        table === "pv_claims" &&
        result.some(
          (r) => r.member_id === userId || r.status === "approved" || r.status === "rejected",
        )
      )
        return void (await route.fulfill({
          status: 403,
          json: { message: "Claim cannot be reviewed" },
        }));
      result.forEach((row) => {
        Object.assign(row, request.postDataJSON());
        if (table === "exercises" || table === "programs" || table === "rewards")
          row.updated_at = new Date().toISOString();
        if (table === "redemptions") {
          row.reviewed_by = userId;
          row.reviewed_at = new Date().toISOString();
          if (row.status === "rejected") {
            const ledger = tables.pv_ledger ?? (tables.pv_ledger = []);
            if (!ledger.some((r) => r.redemption_id === row.id && r.source === "refund")) {
              ledger.push({
                id: crypto.randomUUID(),
                member_id: row.member_id,
                redemption_id: row.id,
                source: "refund",
                points: row.cost_pv,
              });
              const reward = tables.rewards?.find((r) => r.id === row.reward_id);
              if (reward && reward.stock !== null) reward.stock = Number(reward.stock) + 1;
            }
          }
        }
        if (table === "pv_claims") {
          row.reviewed_by = userId;
          row.reviewed_at = new Date().toISOString();
          if (row.status === "approved") {
            const ledger = tables.pv_ledger ?? (tables.pv_ledger = []);
            if (!ledger.some((r) => r.claim_id === row.id))
              ledger.push({
                claim_id: row.id,
                member_id: row.member_id,
                points: tables.pv_tasks?.find((t) => t.id === row.task_id)?.points,
              });
          }
        }
        if (["food_logs", "water_logs", "training_policies"].includes(table))
          row.revision = Number(row.revision ?? 0) + 1;
      });
    } else if (request.method() === "DELETE") {
      if (table === "progress_photos") {
        const removed = new Set(result.map((row) => row.id));
        tables.photo_deletion_queue = (tables.photo_deletion_queue ?? []).filter(
          (row) => !removed.has(row.photo_id),
        );
      }
      tables[table] = source.filter((row) => !filter(row));
      if (!request.headers()["prefer"]?.includes("return=representation")) result = [];
    }
    if (
      table === "pv_claims" &&
      request.method() === "GET" &&
      url.searchParams.get("select")?.includes("pv_tasks(")
    )
      result = result.map((row) => ({
        ...row,
        pv_tasks: tables.pv_tasks?.find((task) => task.id === row.task_id) ?? null,
      }));
    if (
      table === "member_badges" &&
      request.method() === "GET" &&
      url.searchParams.get("select")?.includes("badges(")
    )
      result = result.map((row) => ({
        ...row,
        badges: tables.badges?.find((badge) => badge.code === row.badge_code) ?? null,
      }));
    if (
      table === "set_logs" &&
      request.method() === "GET" &&
      url.searchParams.get("select")?.includes("workout_sessions")
    )
      result = result.map((row) => ({
        ...row,
        workout_sessions: tables.workout_sessions!.find((s) => s.id === row.session_id) ?? null,
      }));
    if (table === "set_logs" && request.method() === "GET")
      result = result.map((row) => ({
        ...row,
        ...(url.searchParams.get("select")?.includes("workout_exercises")
          ? {
              workout_exercises:
                tables.workout_exercises?.find((slot) => slot.id === row.workout_exercise_id) ??
                null,
            }
          : {}),
        ...(url.searchParams.get("select")?.includes("exercises(")
          ? {
              exercises:
                tables.exercises?.find((exercise) => exercise.id === row.exercise_id) ?? null,
            }
          : {}),
      }));
    if (table === "workout_sessions")
      result = result.map((row) => ({
        ...row,
        set_logs: url.searchParams.get("select")?.includes("set_logs(reps")
          ? tables
              .set_logs!.filter((s) => s.session_id === row.id)
              .map((s) => ({
                ...s,
                exercises: tables.exercises!.find((e) => e.id === s.exercise_id),
                workout_exercises: tables.workout_exercises?.find(
                  (e) => e.id === s.workout_exercise_id,
                ),
              }))
          : [{ count: tables.set_logs!.filter((s) => s.session_id === row.id).length }],
      }));
    if (request.method() === "GET") {
      // Apply PostgREST order=col.desc,col2.asc before the limit, like the real API (stable sort).
      // ponytail: leaderboard only; other fixtures still rely on insertion order. Widen when they are fixed.
      const order = (url.searchParams.get("order") ?? "")
        .split(",")
        .filter(Boolean)
        .map((part) => part.split("."));
      if (order.length && table === "leaderboard_weekly")
        result = [...result].sort((a, b) => {
          for (const [key, dir] of order) {
            const x = a[key!],
              y = b[key!];
            if (x === y) continue;
            if (x == null) return 1;
            if (y == null) return -1;
            const diff = (x as string | number) < (y as string | number) ? -1 : 1;
            return dir === "desc" ? -diff : diff;
          }
          return 0;
        });
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 1000);
      result = result.slice(offset, offset + limit);
    }
    const object = request.headers()["accept"]?.includes("vnd.pgrst.object");
    await route.fulfill({
      status: request.method() === "POST" ? 201 : 200,
      headers: {
        "content-range": `0-${Math.max(0, result.length - 1)}/${result.length}`,
        "access-control-expose-headers": "Content-Range",
      },
      json: object ? (result[0] ?? null) : result,
    });
  });
  return {
    tables,
    loseImportResponse: (after = 1) => {
      loseImportAfter = after;
    },
    loseSetResponse: () => {
      loseNextSetResponse = true;
    },
    setPosts: () => setPosts,
    loseBodyResponse: () => {
      loseNextBodyResponse = true;
    },
    loseWaterResponse: () => {
      loseNextWaterResponse = true;
    },
    loseFoodResponse: () => {
      loseNextFoodResponse = true;
    },
  };
}
