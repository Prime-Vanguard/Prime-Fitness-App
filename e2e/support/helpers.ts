import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { userId, exerciseId, secondExercise, type Row, fakeBackend } from "./fake-backend";

export async function chooseFromLibrary(page: Page, name: string) {
  const row = page.getByRole("dialog").getByRole("listitem").filter({ hasText: name });
  const add = row.getByRole("button", { name: "Add", exact: true });
  if (await add.count()) {
    await add.click();
    await page.getByRole("button", { name: "Insert selected exercises", exact: true }).click();
  } else await row.getByRole("button", { name: "Use", exact: true }).click();
}

export async function expectAlignedControls(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const errors: string[] = [],
          width = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > width + 1) {
          errors.push(`Page overflows: ${document.documentElement.scrollWidth}/${width}`);
          for (const el of [...document.querySelectorAll("main *")]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && (r.left < -1 || r.right > width + 1);
            })
            .slice(0, 8)) {
            const r = el.getBoundingClientRect();
            errors.push(`${el.tagName}.${el.className}: ${r.left}/${r.right}`);
          }
        }
        for (const node of document.querySelectorAll<HTMLSelectElement>("select")) {
          const box = node.getBoundingClientRect(),
            style = getComputedStyle(node);
          if (!box.width || !box.height || style.visibility === "hidden") continue;
          const name =
            node.getAttribute("aria-label") ||
            node.closest("label")?.textContent?.trim().slice(0, 50) ||
            node.id;
          if (box.left < -1 || box.right > width + 1)
            errors.push(`${name}: outside viewport ${box.left}/${box.right}`);
          if (box.height < 43) errors.push(`${name}: target height ${box.height}`);
          if (parseFloat(style.paddingInlineStart) < 11 || parseFloat(style.paddingInlineEnd) < 35)
            errors.push(`${name}: missing text/chevron padding`);
          const label = node.closest("label");
          if (!label || getComputedStyle(label).display.includes("flex")) continue;
          const lines = [...label.childNodes]
            .filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
            .flatMap((n) => {
              const range = document.createRange();
              range.selectNodeContents(n);
              return [...range.getClientRects()].filter((r) => r.height > 0);
            });
          if (lines.length && box.top < Math.max(...lines.map((r) => r.bottom)) + 5)
            errors.push(`${name}: label/control gap is too small`);
        }
        return errors;
      }),
    )
    .toEqual([]);
}

export async function openCardioHistory(page: Page) {
  const history = page.locator("[data-cardio-history]");
  await expect(history).toBeVisible();
  if ((await history.getAttribute("open")) !== null) return;
  // Keyboard toggle: in CI the panel container sometimes took the tap after a HIIT save.
  await history.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(history).toHaveAttribute("open", "");
}

/** A friend's post as feed_action returns it, with the shared fixture exercises. */
export function feedPostFixture(overrides: Row = {}) {
  return {
    id: crypto.randomUUID(),
    member_id: crypto.randomUUID(),
    author: "Training Friend",
    mine: false,
    audience: null,
    created_at: new Date().toISOString(),
    respect: 2,
    fire: 0,
    reaction: null,
    summary: {
      title: "Push day",
      finished_at: new Date().toISOString(),
      duration_seconds: 3000,
      volume_kg: 2400,
      working_sets: 6,
      hold_seconds: 0,
      exercise_count: 2,
      exercises: [
        {
          exercise_id: exerciseId,
          name_en: "Bench Press",
          name_ar: "ضغط صدر",
          sets: 4,
          best: { weight_kg: 60, reps: 5 },
          new_best: true,
        },
        {
          exercise_id: secondExercise,
          name_en: "Barbell Row",
          name_ar: null,
          sets: 2,
          best: null,
          new_best: false,
        },
      ],
    },
    ...overrides,
  };
}

export function seedAdminPods(backend: Awaited<ReturnType<typeof fakeBackend>>, count = 3) {
  const pod = "00000000-0000-4000-8000-000000009001",
    leaderA = "00000000-0000-4000-8000-000000009002",
    leaderB = "00000000-0000-4000-8000-000000009003";
  const members = Array.from({ length: count }, (_, i) => ({
    ...backend.tables.profiles![0],
    id: `00000000-0000-4000-8000-${String(10000 + i).padStart(12, "0")}`,
    display_name: `Roster ${i + 1}`,
    email: `roster-${i + 1}@test.invalid`,
  }));
  backend.tables.profiles!.push(
    { ...backend.tables.profiles![0], id: leaderA, display_name: "Leader A" },
    { ...backend.tables.profiles![0], id: leaderB, display_name: "Leader B" },
    ...members,
  );
  backend.tables.user_roles = [
    { user_id: userId, role: "admin" },
    { user_id: leaderA, role: "pod_leader" },
    { user_id: leaderB, role: "pod_leader" },
  ];
  backend.tables.pods = [
    {
      id: pod,
      name: "Test Pod",
      leader_id: leaderA,
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-29T00:00:00Z",
      description: null,
    },
  ];
  backend.tables.pod_members = members
    .slice(0, Math.min(count, 1005))
    .map((p) => ({ pod_id: pod, member_id: p.id, created_at: "2026-10-29T00:00:00Z" }));
  return { pod, leaderA, leaderB, members };
}

export function seedPvReviews(backend: Awaited<ReturnType<typeof fakeBackend>>, count = 3) {
  const task = crypto.randomUUID();
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  backend.tables.pv_tasks = [
    {
      id: task,
      title_en: "Weekly accountability",
      title_ar: "المتابعة الأسبوعية",
      points: 50,
      active: true,
      created_by: userId,
      created_at: "2026-10-01T10:00:00Z",
      description: null,
    },
  ];
  const people = Array.from({ length: count }, (_, i) => ({
    ...backend.tables.profiles![0],
    id: `00000000-0000-4000-8000-${String(40000 + i).padStart(12, "0")}`,
    display_name: `PV Member ${i + 1}`,
    email: `pv-${i + 1}@test.invalid`,
  }));
  backend.tables.profiles!.push(...people);
  backend.tables.pv_claims = people.map((person) => ({
    id: crypto.randomUUID(),
    task_id: task,
    member_id: person.id,
    note: "<script>window.badEvidence = true</script>\nCompleted the task.",
    status: "pending",
    review_note: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: "2026-10-02T10:00:00Z",
  }));
  backend.tables.pv_claims.push({
    ...backend.tables.pv_claims[0],
    id: crypto.randomUUID(),
    member_id: userId,
  });
  backend.tables.pv_ledger = [];
  return { task, people, claims: backend.tables.pv_claims };
}

export const stableEditorValue = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(stableEditorValue).join(",")}]`
    : value && typeof value === "object"
      ? `{${Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${JSON.stringify(k)}:${stableEditorValue(v)}`)
          .join(",")}}`
      : JSON.stringify(value);
export function seedProgramEditor(backend: Awaited<ReturnType<typeof fakeBackend>>) {
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const program = crypto.randomUUID(),
    member = crypto.randomUUID();
  backend.tables.profiles!.push({
    ...backend.tables.profiles![0],
    id: member,
    display_name: "Program member",
    email: "program-member@test.invalid",
  });
  backend.tables.programs = [
    {
      id: program,
      name: "Editable strength",
      weeks: 2,
      description: null,
      created_by: userId,
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
    },
  ];
  backend.tables.program_items = [
    {
      id: crypto.randomUUID(),
      program_id: program,
      exercise_id: exerciseId,
      week: 1,
      day: 1,
      target_sets: 3,
      target_reps: "8-12",
      position: 0,
      created_at: "2026-10-01T00:00:00Z",
    },
    {
      id: crypto.randomUUID(),
      program_id: program,
      exercise_id: secondExercise,
      week: 2,
      day: 2,
      target_sets: 4,
      target_reps: "6-8",
      position: 0,
      created_at: "2026-10-01T00:00:00Z",
    },
  ];
  backend.tables.program_versions = [];
  backend.tables.program_assignments = [];
  return { program, member };
}
export function editorSnapshot(backend: Awaited<ReturnType<typeof fakeBackend>>, id: string) {
  const items = backend.tables.program_items!.filter((r) => r.program_id === id),
    used = new Set(items.map((r) => r.exercise_id));
  return {
    program: backend.tables.programs!.find((p) => p.id === id),
    items: [...items]
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .map(({ created_at: _created, ...row }) => row),
    exercises: backend.tables
      .exercises!.filter((e) => used.has(e.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .map((e) =>
        Object.fromEntries(
          [
            "id",
            "name_en",
            "name_ar",
            "muscle",
            "equipment",
            "logging_mode",
            "load_convention",
          ].map((k) => [k, e[k]]),
        ),
      ),
  };
}
export async function mockProgramEditor(
  context: BrowserContext,
  backend: Awaited<ReturnType<typeof fakeBackend>>,
  loseResponses = false,
) {
  let failCopy = loseResponses,
    losePublish = loseResponses,
    loseAssignment = loseResponses;
  const calls = { copy: 0, publish: 0, assignment: 0 };
  await context.route("**/rest/v1/rpc/review_program_draft", async (route) => {
    const input = route.request().postDataJSON(),
      current = editorSnapshot(backend, input._program);
    if (stableEditorValue(current) !== stableEditorValue(input._expected))
      return route.fulfill({
        status: 409,
        json: { message: "Program preview changed; reload and review again" },
      });
    if (input._action === "copy") {
      calls.copy++;
      if (failCopy) {
        failCopy = false;
        return route.fulfill({ status: 503, json: { message: "Copy unavailable" } });
      }
      const source = backend.tables.program_items!.filter(
        (r) => r.program_id === input._program && r.week === 1,
      );
      backend.tables.program_items = backend.tables.program_items!.filter(
        (r) => r.program_id !== input._program || r.week === 1,
      );
      for (let week = 2; week <= Number(current.program!.weeks); week++)
        for (const row of source)
          backend.tables.program_items.push({ ...row, id: crypto.randomUUID(), week });
      return route.fulfill({ json: { copied: true } });
    }
    calls.publish++;
    const items = backend.tables
      .program_items!.filter((r) => r.program_id === input._program)
      .sort(
        (a, b) =>
          Number(a.week) - Number(b.week) ||
          Number(a.day) - Number(b.day) ||
          Number(a.position) - Number(b.position) ||
          String(a.id).localeCompare(String(b.id)),
      )
      .map((row) => {
        const ex = backend.tables.exercises!.find((e) => e.id === row.exercise_id)!;
        return {
          ...Object.fromEntries(
            ["id", "exercise_id", "week", "day", "target_sets", "target_reps", "position"].map(
              (k) => [k, row[k]],
            ),
          ),
          ...Object.fromEntries(
            ["name_en", "name_ar", "muscle", "equipment", "logging_mode", "load_convention"].map(
              (k) => [k, ex[k]],
            ),
          ),
        };
      });
    let version = backend.tables.program_versions!.find(
      (v) =>
        v.program_id === input._program && stableEditorValue(v.items) === stableEditorValue(items),
    );
    if (!version) {
      version = {
        id: crypto.randomUUID(),
        program_id: input._program,
        version: backend.tables.program_versions!.length + 1,
        name: current.program!.name,
        weeks: current.program!.weeks,
        description: current.program!.description,
        created_at: new Date().toISOString(),
        created_by: userId,
        items,
      };
      backend.tables.program_versions!.push(version);
    }
    if (losePublish) {
      losePublish = false;
      return route.abort("connectionfailed");
    }
    return route.fulfill({ json: { version_id: version.id } });
  });
  await context.route("**/rest/v1/rpc/review_program_assignment", async (route) => {
    calls.assignment++;
    const input = route.request().postDataJSON(),
      active = backend.tables.program_assignments!.find(
        (r) => r.member_id === input._member && r.active,
      );
    if (active?.program_version_id === input._version) return route.fulfill({ json: active.id });
    if ((active?.id ?? null) !== input._expected)
      return route.fulfill({
        status: 409,
        json: { message: "Active assignment changed; reload and review again" },
      });
    for (const row of backend.tables.program_assignments!)
      if (row.member_id === input._member) row.active = false;
    const version = backend.tables.program_versions!.find((v) => v.id === input._version)!,
      row = {
        id: crypto.randomUUID(),
        program_id: version.program_id,
        program_version_id: version.id,
        member_id: input._member,
        active: true,
        assigned_by: userId,
        start_date: "2026-10-30",
        created_at: new Date().toISOString(),
      };
    backend.tables.program_assignments!.push(row);
    if (loseAssignment) {
      loseAssignment = false;
      return route.abort("connectionfailed");
    }
    return route.fulfill({ json: row.id });
  });
  return calls;
}

export async function trainingFeatures(context: BrowserContext, flags: Row) {
  await context.route("**/rest/v1/rpc/get_training_features", (route) =>
    route.fulfill({
      json: {
        guidance: false,
        logging: false,
        progression: false,
        scheduling: false,
        imports: false,
        offline: false,
        ...flags,
      },
    }),
  );
}

export const paidCampaign = ["workouts", "nutrition", "body", "week"].map((quest) => ({
  week_start: "2026-11-30",
  quest,
  progress: quest === "nutrition" ? 5 : quest === "week" ? 3 : quest === "body" ? 1 : 3,
  goal: quest === "nutrition" ? 5 : quest === "body" ? 1 : 3,
  xp: quest === "week" ? 750 : 250,
  awarded: true,
  pays: true,
}));
