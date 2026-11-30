import { test, expect } from "@playwright/test";
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { userId, exerciseId, secondExercise, type Row, fakeBackend } from "./support/fake-backend";
import { openCardioHistory, trainingFeatures } from "./support/helpers";

test("cardio logs remain available after an offline reload and sync with one stable identity", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await trainingFeatures(context, { cardio: true });
  const accepted = new Map<string, Row>();
  await context.route("**/rest/v1/rpc/get_cardio_history", (route) =>
    route.fulfill({ json: [...accepted.values()] }),
  );
  await context.route("**/rest/v1/rpc/save_cardio_log", (route) => {
    const body = route.request().postDataJSON();
    const row = {
      ...body._data,
      id: body._id,
      member_id: userId,
      revision: body._expected + 1,
      deleted_at: null,
    };
    accepted.set(body._id, row);
    return route.fulfill({ json: { status: "applied", record: row, revision: row.revision } });
  });
  await page.goto("/train?section=cardio");
  await page.getByRole("button", { name: "Steady-state cardio", exact: true }).click();
  await page.getByLabel("Duration (minutes)", { exact: true }).fill("12.5");
  await page.getByLabel("Distance (km)", { exact: true }).fill("2");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Save cardio on this device", exact: true }).click();
  await expect(
    page.locator("[data-cardio-history] li").getByText("12.5 min", { exact: false }).first(),
  ).toBeVisible();
  await page.reload();
  await openCardioHistory(page);
  await expect(
    page.locator("[data-cardio-history] li").getByText("12.5 min", { exact: false }).first(),
  ).toBeVisible();
  expect(accepted.size).toBe(0);
  await context.setOffline(false);
  await page.getByRole("button", { name: /Retry cardio sync/ }).click();
  await expect.poll(() => accepted.size).toBe(1);
  expect([...accepted.values()][0]).toMatchObject({ duration_seconds: 750, distance_m: 2000 });
});

test("logs offline, survives refresh, syncs retry IDs once, then finishes", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await expect(page.getByRole("button", { name: "Log set", exact: true })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls: string[] = [];
    for (const name of names)
      for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
    return urls;
  });
  expect(cached.some((url) => url.endsWith("/train"))).toBe(true);
  expect(cached.some((url) => /\/auth\/v1|\/rest\/v1|\/storage\/v1/.test(url))).toBe(false);
  await context.setOffline(true);
  await page.getByLabel("Reps", { exact: true }).fill("5");
  await page.getByLabel("kg", { exact: true }).fill("100");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect(page.getByText(/On device/)).toBeVisible();
  await expect(page.locator('[data-workout-sync-state="pending"]')).toContainText(
    "Offline · Saved on device · waiting to sync",
  );
  await page.reload();
  await expect(page.getByText(/On device/)).toBeVisible();
  await expect(page.locator('[data-workout-sync-state="pending"]')).toBeVisible();
  backend.loseSetResponse();
  await context.setOffline(false);
  await expect.poll(() => backend.setPosts()).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("button", { name: "Retry sync" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  expect(backend.tables.set_logs).toHaveLength(1);
  await page.getByRole("button", { name: "Finish workout", exact: true }).click();
  await expect(page.locator("[data-stitch-workout-review]")).toContainText("500 kg");
  await page.screenshot({ path: "artifacts/stitch-finish-review.png", fullPage: true });
  await page.getByRole("button", { name: "Save workout", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start workout", exact: true })).toBeVisible();
  expect(backend.tables.workout_sessions![0]!.finished_at).toBeTruthy();
  await page.screenshot({ path: "test-results/training-mobile.png", fullPage: true });
});

test("offline caching retains complete older body history while online", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  backend.tables.body_measurements = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      measured_on: "2026-09-01",
      weight_kg: 70,
      waist_cm: 80,
      body_fat_pct: 15,
      revision: 1,
    },
  ];
  await page.goto("/progress?section=body");
  await page.setViewportSize({ width: 1024, height: 850 });
  await expect(page.getByRole("columnheader", { name: "Weight (kg)", exact: true })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "2026-09-01" })).toContainText("70");
});
test("offline meals water body and wellness survive refresh then sync once", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  await page.goto("/progress?section=body");
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/nutrition");
  await expect(page.getByText("0 / 2500 ml", { exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await page.getByLabel("Calories", { exact: true }).fill("500");
  await page.getByLabel("Protein", { exact: true }).fill("40");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await page.getByRole("button", { name: "+250 ml", exact: true }).click();
  await expect(page.getByText("250 / 2500 ml", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Progress", exact: true }).click();
  await page.getByRole("button", { name: "Body", exact: true }).click();
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await page.getByLabel("Weight kg", { exact: true }).fill("80");
  await page.getByRole("button", { name: "Save measurement", exact: true }).click();
  await page.getByLabel("Sleep hours", { exact: true }).fill("7");
  await page.getByLabel("Energy 1–5", { exact: true }).fill("4");
  await page.getByRole("button", { name: "Save check-in on device", exact: true }).click();
  await expect(page.getByText("4 entries saved on this device", { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByText("4 entries saved on this device", { exact: false })).toBeVisible();
  expect(backend.tables.food_logs).toHaveLength(0);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => backend.tables.food_logs!.length).toBe(1);
  await expect.poll(() => backend.tables.water_logs!.length).toBe(1);
  await expect.poll(() => backend.tables.body_measurements?.length).toBe(1);
  await expect.poll(() => backend.tables.wellness_checkins?.length).toBe(1);
  await page.reload();
  expect(backend.tables.food_logs).toHaveLength(1);
  expect(backend.tables.wellness_checkins).toHaveLength(1);
});

test("sync recovery compares fields and reviews choices before retaining server data", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  await page.goto("/nutrition");
  await expect(page.getByText("0 / 2500 ml", { exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.getByRole("button", { name: "+250 ml", exact: true }).click();
  await expect(page.getByText("1 entries saved on this device", { exact: false })).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("prime-fitness-member-data", 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("members", "readwrite"),
        store = tx.objectStore("members"),
        keys = store.getAllKeys();
      keys.onsuccess = () => {
        const key = keys.result[0]!,
          get = store.get(key);
        get.onsuccess = () => {
          const state = get.result,
            m = state.queue[0];
          m.status = "conflict";
          m.error = "A newer water entry exists";
          m.server_revision = 2;
          m.server = { ...m.payload, ml: 500, revision: 2 };
          store.put(state, key);
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  const panel = page.getByRole("region", { name: "Member sync", exact: true });
  await expect(panel.getByText(/^Water \(ml\)/)).toBeVisible();
  await expect(panel.getByText("250", { exact: true })).toBeVisible();
  await expect(panel.getByText("500", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Keep server", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review conflict choice", exact: true });
  await expect(review).toContainText("discard this record’s unsynced device changes");
  await review.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(panel.getByText(/^Water \(ml\)/)).toBeVisible();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/sync-conflict-ar-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
  await page
    .getByRole("region", { name: "مزامنة السجلات", exact: true })
    .getByRole("button", { name: "اعتماد الخادم", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "مراجعة حل التعارض", exact: true })
    .getByRole("button", { name: "تأكيد التغييرات", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "مزامنة السجلات", exact: true })).toHaveCount(0);
  await expect(page.getByText(/^500\s*\/\s*2500/)).toBeVisible();
});

test("two tabs preserve both sets and failed local writes are never reported as saved", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await expect(page.getByRole("button", { name: "Log set", exact: true })).toBeVisible();
  const second = await context.newPage();
  await second.goto("/train");
  await expect(second.getByRole("button", { name: "Log set", exact: true })).toBeVisible();
  await page.getByLabel("Reps", { exact: true }).fill("5");
  await second.getByLabel("Reps", { exact: true }).fill("8");
  await Promise.all([
    page.getByRole("button", { name: "Log set", exact: true }).click(),
    second.getByRole("button", { name: "Log set", exact: true }).click(),
  ]);
  await expect.poll(() => backend.tables.set_logs!.length).toBe(2);
  expect(new Set(backend.tables.set_logs!.map((row) => row.id)).size).toBe(2);
  await second.close();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
      IDBObjectStore.prototype.put = original;
      throw new DOMException("Device storage is full", "QuotaExceededError");
    };
  });
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect(page.getByText("Device storage is full", { exact: true })).toBeVisible();
  expect(backend.tables.set_logs).toHaveLength(2);
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("button", { name: "Retry sync" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => backend.tables.set_logs!.length).toBe(3);
});

test("backup preview restores missing logs and rejects another owner", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.progress_photos = [];
  backend.tables.food_logs = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      log_date: "2026-10-25",
      created_at: "2026-10-25T10:00:00Z",
      meal: "snack",
      name: "Saved meal",
      calories: 500,
      protein_g: 40,
      carbs_g: 50,
      fat_g: 10,
    },
  ];
  await page.goto("/profile?section=privacy");
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download full backup (JSON)", exact: true }).click();
  const download = await downloadEvent;
  const backup = JSON.parse(readFileSync((await download.path())!, "utf8"));
  expect(backup.data.food_logs).toHaveLength(1);
  backend.tables.food_logs = [];
  const file = (value: unknown) => ({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(value)),
  });
  await page.getByLabel("Choose backup to review").setInputFiles(file(backup));
  await expect(page.getByText(/Restore preview/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Restore missing personal data", exact: true }),
  ).toBeDisabled();
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/backup-restore-preview-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
  await page
    .getByRole("checkbox", {
      name: "I reviewed the owner, record counts and pending changes. Add missing records without replacing existing history.",
      exact: true,
    })
    .check();
  await page.getByRole("button", { name: "Restore missing personal data", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Missing personal records restored." }),
  ).toBeVisible();
  expect(backend.tables.food_logs).toHaveLength(1);
  await page
    .getByLabel("Choose backup to review")
    .setInputFiles(file({ ...backup, ownerId: secondExercise }));
  await expect(
    page.getByRole("alert").filter({ hasText: "different account or project" }),
  ).toBeVisible();
});

test("wellness edits preserve existing fields and reject a stale tab without losing its draft", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  backend.tables.wellness_checkins = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      log_date: day,
      sleep_hours: 8,
      energy: 3,
      soreness: 2,
      notes: "Saved wellness",
      revision: 1,
    },
  ];
  await page.goto("/progress?section=body");
  await expect(page.getByLabel("Sleep hours", { exact: true })).toHaveValue("8");
  await page.getByLabel(/^Energy/).fill("4");
  await page.getByRole("button", { name: "Save check-in on device", exact: true }).click();
  await expect.poll(() => backend.tables.wellness_checkins[0].energy).toBe(4);
  expect(backend.tables.wellness_checkins[0]).toMatchObject({
    sleep_hours: 8,
    soreness: 2,
    notes: "Saved wellness",
  });
  await expect(
    page.getByRole("button", { name: "Save check-in on device", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Notes", { exact: true }).fill("Local wellness draft");
  const peer = await context.newPage();
  await peer.goto("/progress?section=body");
  await expect(peer.getByLabel("Notes", { exact: true })).toHaveValue("Saved wellness");
  await peer.getByLabel("Notes", { exact: true }).fill("Peer wellness update");
  await peer.getByRole("button", { name: "Save check-in on device", exact: true }).click();
  await expect.poll(() => backend.tables.wellness_checkins[0].notes).toBe("Peer wellness update");
  await expect(page.getByText("Peer wellness update", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save check-in on device", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("changed in another tab");
  await expect(page.getByLabel("Notes", { exact: true })).toHaveValue("Local wellness draft");
  expect(backend.tables.wellness_checkins[0].notes).toBe("Peer wellness update");
  await page.getByRole("button", { name: "Reload saved check-in", exact: true }).click();
  await expect(page.getByLabel("Notes", { exact: true })).toHaveValue("Peer wellness update");
  await peer.close();
});

test("legacy workout drafts require destination review and preserve IDs through recovery", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const session = crypto.randomUUID(),
    set = crypto.randomUUID();
  await page.goto("/offline.html");
  await page.evaluate(
    async ({ owner, exercise, session, set }) => {
      const d = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open("prime-fitness-workouts", 2);
        r.onupgradeneeded = () => r.result.createObjectStore("workouts");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = d.transaction("workouts", "readwrite");
        tx.objectStore("workouts").put(
          {
            version: 2,
            userId: owner,
            session: {
              id: session,
              member_id: owner,
              started_at: new Date().toISOString(),
              title: "Legacy Day",
              synced: false,
            },
            exercises: [
              {
                id: exercise,
                name_en: "Bench press",
                name_ar: null,
                muscle: "chest",
                equipment: "barbell",
              },
            ],
            sets: [
              {
                id: set,
                session_id: session,
                member_id: owner,
                exercise_id: exercise,
                set_number: 1,
                reps: 8,
                weight_kg: 40,
                rpe: 7,
                created_at: new Date().toISOString(),
                sync: "pending",
              },
            ],
            plan: [],
            superset: [],
            notes: "Legacy recovery notes",
            restEnd: 0,
            phase: "active",
            finishedAt: null,
            error: null,
          },
          owner,
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      d.close();
    },
    { owner: userId, exercise: exerciseId, session, set },
  );
  await page.goto("/train");
  const recovery = page.getByRole("region", { name: "Legacy workout recovery", exact: true });
  await expect(recovery).toBeVisible();
  await expect(
    recovery.getByRole("button", { name: "Recover in this project", exact: true }),
  ).toBeDisabled();
  expect(backend.tables.workout_sessions).toHaveLength(0);
  const download = page.waitForEvent("download");
  await recovery.getByRole("button", { name: "Export legacy draft", exact: true }).click();
  const file = await download;
  const exported = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(exported.project).toBe("unknown");
  expect(exported.workoutDraft.session.id).toBe(session);
  expect(exported.workoutDraft.sets[0].id).toBe(set);
  await recovery.getByRole("checkbox").check();
  await recovery.getByRole("button", { name: "Recover in this project", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Legacy Day", exact: true })).toBeVisible();
  await page.reload();
  await expect(recovery).toHaveCount(0);
  await expect
    .poll(() => backend.tables.set_logs.some((s) => s.id === set), { timeout: 20000 })
    .toBe(true);
  expect(backend.tables.workout_sessions.filter((s) => s.id === session)).toHaveLength(1);
});

test("sync request traffic benchmark", async ({ page, context }) => {
  const phase = process.env["PW_SYNC_TRAFFIC"];
  test.skip(phase !== "before" && phase !== "after", "Opt-in request-count benchmark");
  test.setTimeout(140000);
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  let counts: Record<string, number> = {};
  let recording = false;
  context.on("request", (request) => {
    if (!recording) return;
    const operation = new URL(request.url()).pathname.match(
      /^\/rest\/v1\/(?:rpc\/)?([a-z_]+)$/,
    )?.[1];
    if (!operation) return;
    const key = `${request.method()} ${operation}`;
    counts[key] = (counts[key] ?? 0) + 1;
  });
  await page.goto("/nutrition");
  await expect(page.getByText("0 / 2500 ml", { exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  recording = true;
  // Real time preserves independently mounted polling phases. Split waits keep
  // each wait below one minute; this benchmark is opt-in rather than a CI delay.
  await page.waitForTimeout(32000);
  await page.waitForTimeout(32000);
  recording = false;
  const nutrition = { ...counts };
  counts = {};
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Train", exact: true })
    .click();
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await expect.poll(() => backend.tables.workout_sessions!.length).toBe(1);
  await page.waitForLoadState("networkidle");
  recording = true;
  await page.waitForTimeout(32000);
  recording = false;
  const report = {
    version: 1,
    phase,
    nutritionWindowMs: 64000,
    workoutWindowMs: 32000,
    nutrition,
    workout: { ...counts },
  };
  // Only operation names and counts: never URLs, filters, IDs, headers or bodies.
  mkdirSync("artifacts", { recursive: true });
  writeFileSync(`artifacts/sync-traffic-${phase}.json`, JSON.stringify(report, null, 2) + "\n");
  if (phase === "after") {
    const baseline = existsSync("artifacts/sync-traffic-before.json")
      ? JSON.parse(readFileSync("artifacts/sync-traffic-before.json", "utf8"))
      : JSON.parse(readFileSync("docs/performance/sync-traffic-2026-11-02.json", "utf8")).before;
    const nutritionReads = (rows: Record<string, number>) =>
      ["food_logs", "water_logs", "nutrition_targets"].reduce(
        (total, table) => total + (rows[`GET ${table}`] ?? 0),
        0,
      );
    expect(nutritionReads(nutrition)).toBeLessThanOrEqual(nutritionReads(baseline.nutrition) / 2);
    expect(counts["GET workout_sessions"] ?? 0).toBeLessThanOrEqual(
      (baseline.workout["GET workout_sessions"] ?? 0) / 2,
    );
  }
});

test("accepted member sync refreshes writer and peer rewards without waiting for polling", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  const peer = await context.newPage();
  let writerReads = 0,
    peerReads = 0,
    mutationCalls = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/member_xp_totals")) writerReads++;
  });
  peer.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/member_xp_totals")) peerReads++;
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route("**/rest/v1/rpc/apply_member_mutations", async (route) => {
    mutationCalls++;
    await gate;
    await route.fallback();
  });
  await page.goto("/nutrition");
  await expect(page.getByText("0 / 2500 ml", { exact: true })).toBeVisible();
  await peer.goto("/nutrition");
  await expect(peer.getByText("0 / 2500 ml", { exact: true })).toBeVisible();
  await page.bringToFront();
  await page.waitForLoadState("networkidle");
  await peer.waitForLoadState("networkidle");
  const writerBefore = writerReads,
    peerBefore = peerReads;
  try {
    await page.getByRole("button", { name: "+250 ml", exact: true }).click();
    await expect.poll(() => mutationCalls).toBe(1);
    expect(backend.tables.water_logs).toHaveLength(0);
    expect(writerReads).toBe(writerBefore);
    expect(peerReads).toBe(peerBefore);
  } finally {
    release();
  }
  await expect.poll(() => backend.tables.water_logs!.length).toBe(1);
  await expect.poll(() => writerReads).toBeGreaterThan(writerBefore);
  await expect.poll(() => peerReads).toBeGreaterThan(peerBefore);
  await expect(peer.getByText("250 / 2500 ml", { exact: true })).toBeVisible();
  expect(mutationCalls).toBe(1);
  await peer.close();
});
