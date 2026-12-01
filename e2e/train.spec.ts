import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { userId, exerciseId, secondExercise, type Row, fakeBackend } from "./support/fake-backend";
import {
  chooseFromLibrary,
  expectAlignedControls,
  openCardioHistory,
  trainingFeatures,
} from "./support/helpers";

for (const locale of ["en", "ar"] as const) {
  test(`training comparison layouts keep the focus header and picker controls reachable in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    await trainingFeatures(context, { guidance: true, logging: true });
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    // Enough rows to verify the list scrolls independently of the staged action.
    backend.tables.exercises!.push(
      ...Array.from({ length: 30 }, (_, index) => ({
        ...backend.tables.exercises![0],
        id: crypto.randomUUID(),
        name_en: `Synthetic exercise ${index}`,
        name_ar: `تمرين تجريبي ${index}`,
      })),
    );
    await page.goto("/train");
    await page
      .getByRole("button", { name: l("Start workout", "ابدأ التمرين"), exact: true })
      .click();
    const header = page.locator("[data-workout-focus-header]");
    await expect(header).toHaveCount(1);
    expect((await header.boundingBox())!.height).toBeLessThanOrEqual(64);
    await expect(
      header.getByRole("link", { name: l("Back to Train", "العودة إلى التدريب"), exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: l("Add exercise", "إضافة تمرين"), exact: true }).click();
    const picker = page.getByRole("dialog", {
      name: l("Add exercise", "إضافة تمرين"),
      exact: true,
    });
    await picker
      .getByRole("button", { name: l("Add", "أضف"), exact: true })
      .first()
      .click();
    const insert = picker.getByRole("button", {
      name: l("Insert selected exercises", "إدراج التمارين المحددة"),
      exact: true,
    });
    for (const [width, height] of [
      [320, 600],
      [390, 844],
      [588, 1600],
      [1280, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(insert).toBeInViewport();
      const results = picker.getByRole("list", {
        name: l("Exercise results", "نتائج التمارين"),
        exact: true,
      });
      expect((await results.boundingBox())!.height).toBeGreaterThanOrEqual(80);
      await picker
        .locator("[data-exercise-picker-scroll]")
        .evaluate((node) => (node.scrollTop = node.scrollHeight));
      await expect(insert).toBeInViewport();
      await expect(insert).toContainText("1");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width + 1,
      );
    }
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    expect(backend.tables.set_logs).toHaveLength(0);
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`focused picker keeps shortlist search favorites history and offline insertion in ${locale}`, async ({
    page,
    context,
  }, testInfo) => {
    const backend = await fakeBackend(context, locale);
    backend.tables.exercises!.find((exercise) => exercise.id === secondExercise)!.name_ar =
      "سحب بالبار";
    await trainingFeatures(context, { guidance: true, logging: true });
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    const rows = Array.from({ length: 30 }, (_, index) => ({
      ...backend.tables.exercises![0],
      id: crypto.randomUUID(),
      name_en: `Synthetic exercise ${String(index).padStart(2, "0")}`,
      name_ar: `تمرين تجريبي ${String(index).padStart(2, "0")}`,
      aliases: index === 29 ? ["تمرين خاص نادر"] : [],
      muscle: "back",
      equipment: "dumbbell",
      equipment_tags: ["dumbbell"],
      active: true,
    }));
    backend.tables.exercises!.push(...rows);
    const completed = crypto.randomUUID();
    backend.tables.workout_sessions!.push({
      id: completed,
      member_id: userId,
      title: "Completed synthetic workout",
      origin: "native",
      started_at: "2026-11-11T10:00:00Z",
      finished_at: "2026-11-11T10:40:00Z",
    });
    backend.tables.set_logs!.push({
      id: crypto.randomUUID(),
      session_id: completed,
      member_id: userId,
      exercise_id: secondExercise,
      set_role: "working",
      reps: 8,
      weight_kg: 60,
      created_at: "2026-11-11T10:10:00Z",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/train");
    await page
      .getByRole("button", { name: l("Start workout", "ابدأ التمرين"), exact: true })
      .click();
    const open = () =>
      page.getByRole("button", { name: l("Add exercise", "إضافة تمرين"), exact: true }).click();
    await open();
    const picker = page.getByRole("dialog", {
      name: l("Add exercise", "إضافة تمرين"),
      exact: true,
    });
    const list = picker.getByRole("list", {
      name: l("Exercise results", "نتائج التمارين"),
      exact: true,
    });
    const views = picker.getByRole("navigation", {
      name: l("Exercise views", "طرق عرض التمارين"),
      exact: true,
    });
    const view = (en: string, ar: string) =>
      views.getByRole("button", { name: l(en, ar), exact: true }).click();
    const name = (index: number) => String(rows[index]![locale === "ar" ? "name_ar" : "name_en"]);
    await expect.poll(() => list.getByRole("listitem").count()).toBeLessThanOrEqual(8);
    await view("Recent", "الأخيرة");
    await expect(
      list.getByRole("button", { name: l("Barbell Row", "سحب بالبار"), exact: true }),
    ).toBeVisible();
    await view("All", "الكل");
    await expect(list.getByRole("listitem")).toHaveCount(12);
    await picker
      .getByRole("button", { name: /Show more exercises|عرض المزيد من التمارين/ })
      .click();
    await expect(list.getByRole("listitem")).toHaveCount(24);
    const target = list.getByRole("listitem").filter({ hasText: name(8) });
    await target
      .getByRole("button", {
        name: l("Save favorite: ", "حفظ في المفضلة: ") + name(8),
        exact: true,
      })
      .click();
    await expect(
      target.getByRole("button", {
        name: l("Remove favorite: ", "إزالة من المفضلة: ") + name(8),
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    const scroller = picker.locator("[data-exercise-picker-scroll]");
    await list.getByRole("button", { name: name(15), exact: true }).scrollIntoViewIfNeeded();
    const position = await scroller.evaluate((node) => node.scrollTop);
    await list.getByRole("button", { name: name(15), exact: true }).click();
    await page
      .getByRole("dialog")
      .last()
      .getByRole("button", { name: l("Close", "إغلاق"), exact: true })
      .click();
    await expect
      .poll(async () => Math.abs((await scroller.evaluate((node) => node.scrollTop)) - position))
      .toBeLessThanOrEqual(2);
    await view("Favorites", "المفضلة");
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await list.getByRole("button", { name: l("Add", "أضف"), exact: true }).click();
    const search = picker.getByRole("searchbox", {
      name: l("Search exercises", "ابحث عن تمرين"),
      exact: true,
    });
    await search.fill("تمرين خاص نادر");
    await expect(list.getByRole("button", { name: name(29), exact: true })).toBeVisible();
    await picker
      .getByRole("button", { name: l("Browse by muscle", "تصفح حسب العضلة"), exact: true })
      .click();
    await picker
      .getByRole("group", { name: l("Muscle", "العضلة"), exact: true })
      .getByRole("button", { name: l("Chest", "الصدر"), exact: true })
      .click();
    await expect(list.getByRole("listitem")).toHaveCount(0);
    await expect(
      picker.getByRole("status").filter({ hasText: l("filters apply", "الفلاتر مطبقة") }),
    ).toBeVisible();
    await picker
      .getByRole("button", { name: l("Reset filters", "إعادة ضبط الفلاتر"), exact: true })
      .click();
    await list.getByRole("button", { name: l("Add", "أضف"), exact: true }).click();
    await picker
      .getByRole("button", {
        name: l("Clear exercise search", "مسح البحث عن التمارين"),
        exact: true,
      })
      .click();
    const insert = picker.getByRole("button", {
      name: l("Insert selected exercises", "إدراج التمارين المحددة"),
      exact: true,
    });
    await expect(insert).toContainText("2");
    await expect(insert).toBeInViewport();
    await page.screenshot({ path: `artifacts/focused-picker-${locale}.png` });
    await insert.click();
    await expect(picker).toBeHidden();
    // The compatibility config blocks service workers; installed-shell/offline
    // recovery is verified by the production Chrome run, while WebKit checks refresh.
    if (testInfo.project.name === "mobile-chromium") {
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await expect
        .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 })
        .toBe(true);
      await context.setOffline(true);
    }
    await page.reload();
    await open();
    await view("Favorites", "المفضلة");
    await expect(list.getByRole("button", { name: name(8), exact: true })).toBeVisible();
    await view("Recent", "الأخيرة");
    await expect(list.getByRole("button", { name: name(29), exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(`[data-exercise-id="${rows[8]!.id}"]`)).toHaveCount(1);
    await expect(page.locator(`[data-exercise-id="${rows[29]!.id}"]`)).toHaveCount(1);
    expect(backend.tables.set_logs).toHaveLength(1);
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`Stitch media-first workout and shell preserve drafts in ${locale}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120000);
    const backend = await fakeBackend(context, locale),
      version = crypto.randomUUID();
    await trainingFeatures(context, { guidance: true, logging: true, cardio: true });
    await context.route("**/rest/v1/rpc/get_cardio_history", (route) =>
      route.fulfill({ json: [] }),
    );
    backend.tables.program_assignments = [
      { id: crypto.randomUUID(), member_id: userId, program_version_id: version, active: true },
    ];
    backend.tables.program_versions = [
      {
        id: version,
        name: "Studio program",
        version: 1,
        weeks: 1,
        items: [
          {
            id: crypto.randomUUID(),
            exercise_id: exerciseId,
            week: 1,
            day: 1,
            position: 0,
            target_sets: 3,
            target_reps: "8–12",
            name_en: "Bench Press",
            name_ar: "ضغط الصدر",
            muscle: "chest",
            equipment: "barbell",
            logging_mode: "weighted_reps",
            load_convention: "external_total",
          },
        ],
      },
    ];
    const externalFonts: string[] = [];
    page.on("request", (request) => {
      if (/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(request.url()))
        externalFonts.push(request.url());
    });
    await page.goto("/train");
    const name = (en: string, ar: string) => (locale === "ar" ? ar : en);
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("[data-studio-shell]")).toBeVisible();
      await expectAlignedControls(page);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `artifacts/studio-shell-${locale}-${width}.png`,
        fullPage: true,
      });
    }
    expect(externalFonts).toEqual([]);
    await page.setViewportSize({ width: 393, height: 850 });
    await page.getByRole("button", { name: name("Cardio", "الكارديو"), exact: true }).click();
    await expect(page).toHaveURL(/section=cardio/);
    await expect(
      page.getByText(name("Cardio & HIIT", "الكارديو وHIIT"), { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: name("Back to workouts", "العودة إلى التمارين"), exact: true })
      .click();
    await page.getByRole("button", { name: name("My program", "برنامجي"), exact: true }).click();
    await page
      .getByRole("button", { name: name("Start this day", "ابدأ هذا اليوم"), exact: true })
      .click();
    const first = page.getByRole("group", {
      name: name("Planned set 1", "مجموعة مخططة 1"),
      exact: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const preview = page.locator("[data-exercise-preview]");
    await expect(preview).toBeVisible();
    const previewBox = (await preview.boundingBox())!;
    expect(previewBox.x).toBe(16);
    expect(previewBox.width).toBe(358);
    expect(await preview.evaluate((node) => getComputedStyle(node).borderTopLeftRadius)).toBe(
      "12px",
    );
    // The demonstration is a thumbnail so the set inputs stay on the first screen.
    await expect(
      preview.getByRole("button", { name: /View exercise demonstration|عرض الشرح المرئي/ }),
    ).toBeVisible();
    expect((await first.boundingBox())!.y + 100).toBeLessThan(844);
    await page.screenshot({ path: `artifacts/stitch-workout-${locale}-390.png`, fullPage: true });
    await first.getByLabel("kg", { exact: true }).fill("52.5");
    await first.getByLabel(name("Reps", "التكرارات"), { exact: true }).fill("10");
    await page
      .getByRole("button", { name: name("Effort ratings (RPE)", "تقييم الجهد (RPE)"), exact: true })
      .click();
    await first.getByLabel("RPE 1–10", { exact: true }).fill("7.5");
    await page.getByRole("tab", { name: name("History", "السجل"), exact: true }).click();
    await expect(first).toBeHidden();
    await page.getByRole("tab", { name: name("Log", "التسجيل"), exact: true }).focus();
    await page.keyboard.press("Home");
    await expect(first.getByLabel("kg", { exact: true })).toHaveValue("52.5");
    await page.setViewportSize({ width: 320, height: 850 });
    await expectAlignedControls(page);
    expect((await first.boundingBox())!.height).toBeLessThan(180);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 })
      .toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(first.getByLabel("kg", { exact: true })).toHaveValue("52.5");
    await expect(first.getByLabel("RPE 1–10", { exact: true })).toHaveValue("7.5");
    await page.evaluate(() => window.scrollTo(0, 0));
    const thumb = preview.getByRole("button", {
      name: /View exercise demonstration|عرض الشرح المرئي/,
    });
    await expect(thumb).toBeVisible();
    expect((await thumb.boundingBox())!.y).toBeLessThan((await first.boundingBox())!.y);
    await page.screenshot({ path: `artifacts/studio-workout-${locale}-320.png`, fullPage: true });
    await page
      .getByRole("button", { name: name("Log set 1", "تسجيل المجموعة 1"), exact: true })
      .click();
    await context.setOffline(false);
    await page
      .getByRole("button", { name: name("Exercise options", "خيارات التمرين"), exact: true })
      .click();
    await page
      .getByRole("button", { name: name("Retry sync", "إعادة المزامنة"), exact: true })
      .click();
    await page.keyboard.press("Escape");
    await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
    expect(backend.tables.set_logs![0]).toMatchObject({ weight_kg: 52.5, reps: 10, rpe: 7.5 });
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`Train switcher stays stable across sections and viewport sizes in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    await page.goto("/train");
    const navigation = page.getByRole("navigation", {
      name: locale === "ar" ? "أقسام التدريب" : "Training sections",
      exact: true,
    });
    await expect(navigation).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const slider = navigation.locator("[data-section-slider]");
    await expect(slider).toBeVisible();
    await expect(slider).toHaveCSS("transition-property", /transform/);
    await expect(slider).toHaveCSS("transition-duration", /0.2s/);
    const labels =
      locale === "ar" ? ["تمرين", "برنامجي", "السجل"] : ["Workout", "My program", "History"];
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      let baseline: { x: number; y: number; width: number; height: number } | undefined;
      for (const label of [...labels, labels[0]!]) {
        const selected = navigation.getByRole("button", { name: label, exact: true });
        await selected.click();
        await expect(selected).toHaveAttribute("aria-pressed", "true");
        await expect(navigation.locator('[aria-pressed="true"]')).toHaveCount(1);
        await expect
          .poll(async () => {
            const indicator = (await slider.boundingBox())!;
            const button = (await selected.boundingBox())!;
            return Math.max(
              Math.abs(indicator.x - button.x),
              Math.abs(indicator.width - button.width),
            );
          })
          .toBeLessThanOrEqual(1);
        await page.evaluate(() => window.scrollTo(0, 0));
        const box = (await navigation.boundingBox())!;
        baseline ??= box;
        for (const key of ["x", "y", "width", "height"] as const)
          expect(Math.abs(box[key] - baseline[key])).toBeLessThanOrEqual(1);
        const buttons = await navigation.getByRole("button").all();
        const sizes = await Promise.all(buttons.map((button) => button.boundingBox()));
        for (const size of sizes) {
          expect(size!.height).toBeGreaterThanOrEqual(44);
          expect(Math.abs(size!.width - sizes[0]!.width)).toBeLessThanOrEqual(1);
          expect(size!.x).toBeGreaterThanOrEqual(0);
          expect(size!.x + size!.width).toBeLessThanOrEqual(width + 1);
        }
        if (width === 390)
          await navigation.screenshot({
            path: `artifacts/train-switcher-${locale}-${labels.indexOf(label)}.png`,
          });
      }
    }
    await navigation.getByRole("button", { name: labels[1], exact: true }).click();
    await page.reload();
    await expect(navigation.getByRole("button", { name: labels[1], exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await navigation.getByRole("button", { name: labels[2], exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(navigation.getByRole("button", { name: labels[2], exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(slider).toHaveCSS("transition-property", "none");
    await expect
      .poll(async () => {
        const indicator = (await slider.boundingBox())!;
        const button = (await navigation
          .getByRole("button", { name: labels[2], exact: true })
          .boundingBox())!;
        return Math.abs(indicator.x - button.x);
      })
      .toBeLessThanOrEqual(1);
  });

  test(`Stitch program weeks and day cards retain frozen targets in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    const version = crypto.randomUUID();
    const items = [
      {
        id: crypto.randomUUID(),
        week: 1,
        day: 1,
        position: 0,
        exercise_id: exerciseId,
        name_en: "Frozen Bench",
        name_ar: "ضغط الصدر المعتمد",
        muscle: "chest",
        equipment: "barbell",
        target_sets: 3,
        target_reps: "8–12",
        logging_mode: "weighted_reps",
        load_convention: "external_total",
      },
      {
        id: crypto.randomUUID(),
        week: 1,
        day: 2,
        position: 0,
        exercise_id: secondExercise,
        name_en: "Frozen Row",
        name_ar: "سحب معتمد",
        muscle: "back",
        equipment: "barbell",
        target_sets: 4,
        target_reps: "6–8",
        logging_mode: "weighted_reps",
        load_convention: "external_total",
      },
      {
        id: crypto.randomUUID(),
        week: 2,
        day: 3,
        position: 0,
        exercise_id: exerciseId,
        name_en: "Frozen Bench",
        name_ar: "ضغط الصدر المعتمد",
        muscle: "chest",
        equipment: "barbell",
        target_sets: 2,
        target_reps: "10–12",
        logging_mode: "weighted_reps",
        load_convention: "external_total",
      },
    ];
    backend.tables.program_assignments = [
      { id: crypto.randomUUID(), member_id: userId, program_version_id: version, active: true },
    ];
    backend.tables.program_versions = [
      { id: version, name: "Frozen training block", version: 2, weeks: 2, items },
    ];
    const label = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.goto("/train?section=program");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator("[data-stitch-program]")).toBeVisible();
    await expect(page.locator("[data-program-day]")).toHaveCount(2);
    await expect(page.getByText(label("Frozen Row", "سحب معتمد"), { exact: true })).toBeHidden();
    await page.locator("[data-program-day]").nth(1).locator("summary").click();
    await expect(page.getByText(label("Frozen Row", "سحب معتمد"), { exact: true })).toBeVisible();
    await expectAlignedControls(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/stitch-program-${locale}-390.png`, fullPage: true });
    await page
      .getByRole("navigation", { name: label("Program weeks", "أسابيع البرنامج"), exact: true })
      .getByRole("button")
      .nth(1)
      .click();
    await expect(page.locator("[data-program-day]")).toHaveCount(1);
    await expect(page.locator("[data-program-day]")).toContainText("2 × 10–12");
    await page
      .getByRole("button", { name: label("Start this day", "ابدأ هذا اليوم"), exact: true })
      .click();
    await expect(
      page.getByRole("group", { name: label("Planned set 1", "مجموعة مخططة 1"), exact: true }),
    ).toBeVisible();
    expect(backend.tables.program_versions![0]!.items).toEqual(items);
  });
}

test("editable decimal actual weight survives offline reload and discard is outside collapsed notes", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  const weight = page.getByLabel("kg", { exact: true });
  await weight.fill("");
  await weight.fill("22.5");
  await page.getByLabel("Reps", { exact: true }).fill("8");
  const discard = page.getByRole("button", { name: "Discard workout", exact: true });
  const notes = page
    .locator("details")
    .filter({ has: page.getByText("Session notes & recovery", { exact: true }) });
  await expect(notes).not.toHaveAttribute("open");
  await expect(discard).toBeVisible();
  await expect(notes.getByRole("button", { name: "Discard workout", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Rest settings", exact: true }).click();
  const settings = page.getByRole("dialog");
  await settings.getByRole("slider", { name: /Alert volume/ }).fill("90");
  await settings.getByLabel("Mute rest sound", { exact: true }).check();
  await settings.getByRole("button", { name: "Preview alert", exact: true }).click();
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(weight).toHaveValue("22.5");
  await context.setOffline(false);
  await expect(notes).not.toHaveAttribute("open");
  await discard.click();
  const review = page.getByRole("dialog");
  await expect(review).toContainText("logged sets");
  await expect(
    review.getByRole("button", { name: "Export backup before discarding", exact: true }),
  ).toBeVisible();
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(weight).toHaveValue("22.5");
});

test("exercise picker exposes failed local saves and retries without losing the choice", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByRole("button", { name: "Add exercise", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise", exact: true });
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    let failures = 2;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
      if (this.name === "workouts" && (args[0] as { plan?: unknown[] }).plan?.length) {
        if (--failures === 0) IDBObjectStore.prototype.put = original;
        if (failures >= 0) throw new DOMException("Device storage is full", "QuotaExceededError");
      }
      return original.apply(this, args);
    };
  });
  await chooseFromLibrary(page, "Barbell Row");
  await expect(picker.getByRole("alert")).toContainText("Device storage is full");
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: /^Barbell Row/ }).click();
  const detail = page.getByRole("dialog", { name: "Barbell Row", exact: true });
  await detail.getByRole("button", { name: "Use exercise", exact: true }).click();
  await expect(detail).toBeHidden();
  await picker.getByRole("button", { name: "Insert selected exercises", exact: true }).click();
  await expect(picker.getByRole("alert")).toContainText("Device storage is full");
  await picker.getByRole("button", { name: "Insert selected exercises", exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(page.locator(`[data-exercise-id="${secondExercise}"]`)).toHaveCount(1);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 })
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(`[data-exercise-id="${secondExercise}"]`)).toHaveCount(1);
});

for (const locale of ["en", "ar"] as const) {
  test(`Stitch picker inserts a staged batch atomically across filters and offline retries in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    backend.tables.exercises![0]!.name_ar = "ضغط الصدر";
    backend.tables.exercises![1]!.name_ar = "سحب بالبار";
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.goto("/train");
    await page
      .getByRole("button", { name: l("Start workout", "ابدأ التمرين"), exact: true })
      .click();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 })
      .toBe(true);
    await context.setOffline(true);
    await page.getByRole("button", { name: l("Add exercise", "إضافة تمرين"), exact: true }).click();
    const picker = page.getByRole("dialog", {
      name: l("Add exercise", "إضافة تمرين"),
      exact: true,
    });
    const add = (name: string) =>
      picker
        .getByRole("listitem")
        .filter({ hasText: name })
        .getByRole("button", { name: l("Add", "أضف"), exact: true });
    await add(l("Bench Press", "ضغط الصدر")).click();
    await picker
      .getByRole("button", { name: l("Browse by muscle", "تصفح حسب العضلة"), exact: true })
      .click();
    await picker
      .getByRole("group", { name: l("Muscle", "العضلة"), exact: true })
      .getByRole("button", { name: l("Back", "الظهر"), exact: true })
      .click();
    await add(l("Barbell Row", "سحب بالبار")).click();
    await expect(
      picker.getByRole("button", {
        name: l("Insert selected exercises", "إدراج التمارين المحددة"),
        exact: true,
      }),
    ).toContainText("2");
    expect(await page.locator(`[data-exercise-id="${secondExercise}"]`).count()).toBe(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await picker.screenshot({ path: `artifacts/stitch-picker-${locale}-390.png` });
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
        if (this.name === "workouts" && (args[0] as { plan?: unknown[] }).plan?.length === 2) {
          IDBObjectStore.prototype.put = original;
          throw new DOMException("Device storage is full", "QuotaExceededError");
        }
        return original.apply(this, args);
      };
    });
    const insert = picker.getByRole("button", {
      name: l("Insert selected exercises", "إدراج التمارين المحددة"),
      exact: true,
    });
    await insert.click();
    await expect(picker.getByRole("alert")).toContainText("Device storage is full");
    expect(await page.locator(`[data-exercise-id="${secondExercise}"]`).count()).toBe(0);
    await insert.click();
    await expect(picker).toBeHidden();
    await expect(page.locator("[data-exercise-slot]")).toHaveCount(2);
    const slots = await page
      .locator("[data-exercise-slot]")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-exercise-slot")));
    expect(new Set(slots).size).toBe(2);
    await page.reload();
    await expect(page.locator("[data-exercise-slot]")).toHaveCount(2);
    expect(
      await page
        .locator("[data-exercise-slot]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-exercise-slot"))),
    ).toEqual(slots);
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`advanced configuration saves before returning focus and preserves planned sets offline in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    await trainingFeatures(context, { logging: true });
    const version = crypto.randomUUID();
    backend.tables.program_assignments = [
      { id: crypto.randomUUID(), member_id: userId, program_version_id: version, active: true },
    ];
    backend.tables.program_versions = [
      {
        id: version,
        name: "Configuration test plan",
        version: 1,
        weeks: 1,
        items: [
          {
            id: crypto.randomUUID(),
            exercise_id: exerciseId,
            week: 1,
            day: 1,
            position: 0,
            target_sets: 2,
            target_reps: "8–12",
            name_en: "Bench Press",
            name_ar: "ضغط الصدر",
            muscle: "chest",
            equipment: "barbell",
            logging_mode: "weighted_reps",
            load_convention: "external_total",
          },
        ],
      },
    ];
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.goto("/train?section=program");
    await page
      .getByRole("button", { name: l("Start this day", "ابدأ هذا اليوم"), exact: true })
      .click();
    const planned = page.getByRole("group", {
      name: l("Planned set 1", "مجموعة مخططة 1"),
      exact: true,
    });
    await planned.getByLabel("kg", { exact: true }).fill("50");
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 })
      .toBe(true);
    await context.setOffline(true);
    await page
      .getByRole("button", { name: l("Exercise options", "خيارات التمرين"), exact: true })
      .click();
    const options = page.getByRole("dialog", {
      name: l("Exercise options", "خيارات التمرين"),
      exact: true,
    });
    await options.getByRole("radio", { name: l("Warm-up", "إحماء"), exact: true }).check();
    const weight = options.getByLabel(
      l("Additional set weight (kg)", "وزن المجموعة الإضافية (kg)"),
      { exact: true },
    );
    const reps = options.getByLabel(l("Additional set reps", "تكرارات المجموعة الإضافية"), {
      exact: true,
    });
    await weight.fill("62.5");
    await reps.fill("9");
    await options.getByRole("button", { name: "RPE 7.5", exact: true }).click();
    await expect(options.getByRole("button", { name: "RPE 7.5", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await options.getByRole("button", { name: "RPE 7.5", exact: true }).click();
    await expect(
      options.getByLabel(l("Additional-set RPE", "جهد المجموعة الإضافية"), { exact: true }),
    ).toHaveValue("");
    await options.getByRole("button", { name: "RPE 7.5", exact: true }).click();
    const rest = options.getByLabel(
      l("Additional-set rest seconds", "ثواني راحة المجموعة الإضافية"),
      { exact: true },
    );
    const next = options.getByRole("button", {
      name: l("Continue to set entry", "المتابعة إلى إدخال المجموعة"),
      exact: true,
    });
    await rest.fill("1000");
    await next.click();
    await expect(options.getByRole("alert")).toContainText("600");
    await expect(options.getByRole("alert")).toBeInViewport();
    await rest.fill("141");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<boolean>((resolve, reject) => {
              const request = indexedDB.open("prime-fitness-workouts");
              request.onerror = () => reject(request.error);
              request.onsuccess = () => {
                const database = request.result;
                const read = database.transaction("workouts").objectStore("workouts").getAll();
                read.onsuccess = () => {
                  const value = read.result.find(
                    (workout: {
                      editor?: {
                        drafts?: Record<string, { weight: string; reps: string; rpe: string }>;
                      };
                    }) =>
                      Object.values(workout.editor?.drafts ?? {}).some(
                        (draft) =>
                          draft.weight === "62.5" && draft.reps === "9" && draft.rpe === "7.5",
                      ),
                  );
                  database.close();
                  resolve(!!value);
                };
                read.onerror = () => {
                  database.close();
                  reject(read.error);
                };
              };
            }),
        ),
      )
      .toBe(true);
    await options.evaluate((element) => {
      element.scrollTop = 0;
    });
    await options.screenshot({ path: `artifacts/stitch-advanced-ready-${locale}.png` });
    await page.setViewportSize({ width: 320, height: 420 });
    await expect(options).toBeVisible();
    const box = (await options.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(421);
    expect(
      await options.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
        if (this.name === "workouts" && JSON.stringify(args[0]).includes('"weight":"62.5"')) {
          IDBObjectStore.prototype.put = original;
          throw new DOMException("Device storage is full", "QuotaExceededError");
        }
        return original.apply(this, args);
      };
    });
    await next.click();
    await expect(options.getByRole("alert")).toContainText("Device storage is full");
    await expect(options.getByRole("alert")).toBeInViewport();
    await expect(weight).toHaveValue("62.5");
    expect(backend.tables.set_logs).toHaveLength(0);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await options.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
    await options.evaluate((element) => {
      element.scrollTop = 0;
    });
    await options.screenshot({ path: `artifacts/stitch-advanced-config-${locale}.png` });
    await next.click();
    await expect(options).toBeHidden();
    const entry = page.locator("[data-advanced-set-entry]");
    await expect(entry.getByLabel("kg", { exact: true })).toBeFocused();
    await expect(entry.getByLabel("kg", { exact: true })).toHaveValue("62.5");
    await expect(planned.getByLabel("kg", { exact: true })).toHaveValue("50");
    await expect(
      page.getByRole("combobox", { name: l("Rest", "الراحة"), exact: true }),
    ).toHaveValue("141");
    await page.reload();
    await page
      .getByRole("button", {
        name: l("Additional / advanced set", "مجموعة إضافية / متقدمة"),
        exact: true,
      })
      .click();
    await expect(entry.getByLabel("kg", { exact: true })).toHaveValue("62.5");
    await expect(entry.getByLabel("RPE 1–10", { exact: true })).toHaveValue("7.5");
    await expect(planned.getByLabel("kg", { exact: true })).toHaveValue("50");
    await entry.getByRole("button", { name: l("Log set", "سجّل"), exact: true }).click();
    await context.setOffline(false);
    await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
    expect(backend.tables.set_logs![0]).toMatchObject({
      set_role: "warmup",
      weight_kg: 62.5,
      reps: 9,
      rpe: 7.5,
    });
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`Stitch cardio and HIIT retain configuration and recover a paused timer offline in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    await trainingFeatures(context, { cardio: true });
    const accepted = new Map<string, Row>();
    await context.route("**/rest/v1/rpc/get_cardio_history", (route) =>
      route.fulfill({ json: [] }),
    );
    await context.route("**/rest/v1/rpc/save_cardio_log", (route) => {
      const body = route.request().postDataJSON();
      const record = {
        ...body._data,
        id: body._id,
        member_id: userId,
        revision: body._expected + 1,
        deleted_at: null,
      };
      accepted.set(record.id, record);
      return route.fulfill({ json: { status: "applied", record, revision: record.revision } });
    });
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.goto("/train?section=cardio");
    const hiit = page.getByRole("region", { name: "HIIT", exact: true });
    await hiit.getByLabel(l("Work seconds", "ثواني العمل"), { exact: true }).fill("45");
    await hiit.getByLabel(l("Rest seconds", "ثواني الراحة"), { exact: true }).fill("15");
    await hiit.getByLabel(l("Rounds", "الجولات"), { exact: true }).fill("12");
    await hiit.getByLabel(l("Preparation seconds", "ثواني الاستعداد"), { exact: true }).fill("0");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `artifacts/cardio-reference-ready-${locale}.png`,
      fullPage: true,
    });
    await expect(page.locator("[data-cardio-history]")).not.toHaveAttribute("open", "");
    await expect(
      page.getByRole("combobox", {
        name: l("History activity filter", "تصفية نشاط السجل"),
        exact: true,
      }),
    ).toBeHidden();
    await hiit.getByLabel(l("Work seconds", "ثواني العمل"), { exact: true }).fill("3");
    await hiit.getByLabel(l("Rest seconds", "ثواني الراحة"), { exact: true }).fill("1");
    await hiit.getByLabel(l("Rounds", "الجولات"), { exact: true }).fill("2");
    await hiit.getByLabel(l("Preparation seconds", "ثواني الاستعداد"), { exact: true }).fill("0");
    await expect(hiit.locator("[data-interval-clock]")).toContainText("0:03");
    await page
      .getByRole("button", { name: l("Steady-state cardio", "كارديو مستمر"), exact: true })
      .click();
    await page.getByLabel(l("Duration (minutes)", "المدة (دقائق)"), { exact: true }).fill("6.5");
    await page.getByRole("button", { name: l("Cycling", "الدراجة"), exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expectAlignedControls(page);
    await page.screenshot({ path: `artifacts/stitch-cardio-log-${locale}.png`, fullPage: true });
    await page
      .getByRole("button", { name: l("HIIT intervals", "فترات HIIT"), exact: true })
      .click();
    await expect(hiit.getByLabel(l("Work seconds", "ثواني العمل"), { exact: true })).toHaveValue(
      "3",
    );
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expectAlignedControls(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const summaryBox = (await hiit
      .getByRole("heading", { name: l("Last 7 days", "آخر 7 أيام"), exact: true })
      .boundingBox())!;
    const startBox = (await hiit
      .getByRole("button", { name: l("Start HIIT", "بدء HIIT"), exact: true })
      .boundingBox())!;
    expect(startBox.y).toBeGreaterThan(summaryBox.y + summaryBox.height);
    expect(startBox.height).toBeGreaterThanOrEqual(48);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/stitch-hiit-ready-${locale}.png`, fullPage: true });
    await page
      .getByRole("button", { name: l("Steady-state cardio", "كارديو مستمر"), exact: true })
      .click();
    await expect(
      page.getByLabel(l("Duration (minutes)", "المدة (دقائق)"), { exact: true }),
    ).toHaveValue("6.5");
    await expect(
      page.getByRole("button", { name: l("Cycling", "الدراجة"), exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("button", { name: l("HIIT intervals", "فترات HIIT"), exact: true })
      .click();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await hiit.getByLabel(l("Work seconds", "ثواني العمل"), { exact: true }).fill("0");
    await hiit.getByRole("button", { name: l("Start HIIT", "بدء HIIT"), exact: true }).click();
    await expect(hiit.getByRole("alert")).toContainText(l("24 hours", "24 ساعة"));
    await expect(hiit.getByRole("alert")).toBeInViewport();
    await hiit.getByLabel(l("Work seconds", "ثواني العمل"), { exact: true }).fill("3");
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
        if (
          this.name === "member_references" &&
          JSON.stringify(args[0]).includes('"saved":false')
        ) {
          IDBObjectStore.prototype.put = original;
          throw new DOMException("Device storage is full", "QuotaExceededError");
        }
        return original.apply(this, args);
      };
    });
    await hiit.getByRole("button", { name: l("Start HIIT", "بدء HIIT"), exact: true }).click();
    await expect(hiit.getByRole("alert")).toContainText("Device storage is full");
    await expect(hiit.getByRole("alert")).toBeInViewport();
    await hiit.getByRole("button", { name: l("Start HIIT", "بدء HIIT"), exact: true }).click();
    const pause = hiit.getByRole("button", {
      name: l("Pause intervals", "إيقاف الفترات مؤقتاً"),
      exact: true,
    });
    await expect(pause).toBeInViewport();
    const configuration = hiit.getByRole("heading", {
      name: l("Your interval protocol", "بروتوكول الفترات الخاص بك"),
      exact: true,
    });
    expect((await pause.boundingBox())!.y).toBeLessThan((await configuration.boundingBox())!.y);
    await hiit
      .getByRole("button", { name: l("Pause intervals", "إيقاف الفترات مؤقتاً"), exact: true })
      .click();
    await expect(
      hiit.getByRole("button", { name: l("Resume intervals", "متابعة الفترات"), exact: true }),
    ).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/stitch-hiit-paused-${locale}.png`, fullPage: true });
    await page.reload();
    await hiit
      .getByRole("button", { name: l("Resume intervals", "متابعة الفترات"), exact: true })
      .click();
    await hiit
      .getByRole("button", { name: l("Save completed HIIT", "حفظ HIIT المكتمل"), exact: true })
      .click({ timeout: 12000 });
    await openCardioHistory(page);
    await expect(
      page
        .locator("[data-cardio-history] li")
        .getByText("0.1 " + l("min", "د"), { exact: false })
        .first(),
    ).toBeVisible();
    await page.getByRole("button", { name: l("Edit", "تعديل"), exact: true }).click();
    await expect(
      page.getByLabel(l("Activity date", "تاريخ النشاط"), { exact: true }),
    ).toBeFocused();
    await expect(
      page.getByLabel(l("Duration (minutes)", "المدة (دقائق)"), { exact: true }),
    ).toBeDisabled();
    await expect(page.locator("[data-cardio-history]")).not.toHaveAttribute("open", "");
    await page
      .getByRole("button", { name: l("Cancel edit", "إلغاء التعديل"), exact: true })
      .click();
    await page.reload();
    await expect(
      hiit.getByRole("button", { name: l("Start HIIT", "بدء HIIT"), exact: true }),
    ).toBeVisible();
    expect(accepted.size).toBe(0);
    await openCardioHistory(page);
    await context.setOffline(false);
    await page
      .getByRole("button", { name: new RegExp(l("Retry cardio sync", "إعادة مزامنة الكارديو")) })
      .click();
    await expect.poll(() => accepted.size).toBe(1);
    expect([...accepted.values()][0]).toMatchObject({
      activity: "hiit",
      duration_seconds: 7,
      intervals: { rounds: 2, work: 3, rest: 1, prepare: 0 },
    });
    expect(backend.tables.set_logs).toHaveLength(0);
    expect(backend.tables.workout_sessions).toHaveLength(0);
  });
}

test("cardio conflicts show both records and resubmit against the reviewed server revision", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await trainingFeatures(context, { cardio: true });
  const requests: Row[] = [];
  await context.route("**/rest/v1/rpc/get_cardio_history", (route) => route.fulfill({ json: [] }));
  await context.route("**/rest/v1/rpc/save_cardio_log", (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const row = {
      ...body._data,
      id: body._id,
      member_id: userId,
      revision: body._expected === 0 ? 3 : 4,
      deleted_at: null,
    };
    return route.fulfill({
      json:
        body._expected === 0
          ? {
              status: "conflict",
              record: { ...row, notes: "Server note", duration_seconds: 1800 },
              revision: 3,
            }
          : { status: "applied", record: row, revision: 4 },
    });
  });
  await page.goto("/train?section=cardio");
  await page.getByRole("button", { name: "Steady-state cardio", exact: true }).click();
  await page.getByLabel("Duration (minutes)", { exact: true }).fill("12");
  await page.getByLabel("Notes", { exact: true }).fill("My cardio note");
  await page.getByRole("button", { name: "Save cardio on this device", exact: true }).click();
  await expect(page.getByRole("button", { name: "Review cardio sync", exact: true })).toBeVisible();
  await page.locator("[data-cardio-history] > summary").click();
  await expect(page.getByRole("heading", { name: "Server version", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Review cardio sync", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your device version", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Server version", exact: true })).toBeVisible();
  await expect(page.getByText("Server note", { exact: true })).toBeVisible();
  await expect(page.getByText("My cardio note", { exact: true }).first()).toBeVisible();
  await page
    .getByRole("button", { name: "Submit local against latest revision", exact: true })
    .click();
  await page.getByRole("button", { name: /Retry cardio sync/ }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?._expected).toBe(3);
  expect(requests[1]?._id).toBe(requests[0]?._id);
  await expect(page.getByRole("heading", { name: "Server version", exact: true })).toHaveCount(0);
});

test("focused exercise cards retain drafts and edit the original set with delete undo", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await page.goto("/train");
  await expect(
    page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link"),
  ).toHaveCount(5);
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Primary navigation" })).toHaveCount(0);
  await page.getByLabel("Reps", { exact: true }).fill("6");
  await page.getByLabel("kg", { exact: true }).fill("60");
  await page.getByRole("link", { name: "Minimize", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeVisible();
  await page.getByRole("link", { name: /Workout Continue workout/ }).click();
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("60");
  await page.reload();
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("6");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
  const id = backend.tables.set_logs![0]!.id;
  await page.getByRole("button", { name: "Edit set 1", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reps", { exact: true }).fill("8");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs![0]!.reps).toBe(8);
  expect(backend.tables.set_logs![0]!.id).toBe(id);
  await page.getByRole("button", { name: "Delete set 1", exact: true }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit set 1", exact: true })).toBeVisible();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
  await expect.poll(() => backend.tables.set_logs![0]!.id).toBe(id);
  await page.screenshot({ path: "artifacts/workout-cards-mobile.png", fullPage: true });
});

test("drop segments keep their working root after refresh and root deletion Undo restores every identity", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { logging: true });
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByLabel("kg", { exact: true }).fill("60");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
  const root = backend.tables.set_logs![0]!.id;
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("radio", { name: "Working set", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Warm-up", exact: true })).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Drop segment", exact: true })).toBeChecked();
  await page.getByRole("combobox", { name: "Root working set", exact: true }).selectOption(root);
  await page
    .getByRole("dialog", { name: "Exercise options", exact: true })
    .screenshot({ path: "artifacts/stitch-advanced-set-options.png" });
  await page.getByRole("button", { name: "Continue to set entry", exact: true }).click();
  for (const [weight, reps] of [
    [50, 5],
    [40, 4],
  ]) {
    await page.getByLabel("Reps", { exact: true }).fill(String(reps));
    await page.getByLabel("kg", { exact: true }).fill(String(weight));
    await page.getByRole("button", { name: "Log set", exact: true }).click();
  }
  await expect.poll(() => backend.tables.set_logs!.length).toBe(3);
  const identities = backend.tables.set_logs!.map((row) => row.id).sort();
  const segments = backend.tables.set_logs!.filter((row) => row.set_role === "drop");
  expect(segments.map((row) => row.root_set_id)).toEqual([root, root]);
  expect(segments.map((row) => row.segment_index)).toEqual([1, 2]);
  await page.reload();
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Drop segment", exact: true })).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Root working set", exact: true })).toHaveValue(
    root,
  );
  await page.getByRole("combobox", { name: "Side", exact: true }).selectOption("left");
  await expect(
    page.getByRole("combobox", { name: "Root working set", exact: true }).getByRole("option"),
  ).toHaveCount(1);
  await page.getByRole("combobox", { name: "Side", exact: true }).selectOption("bilateral");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Delete set 1", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.map((row) => row.id).sort()).toEqual(identities);
  expect(
    backend.tables.set_logs!.filter((row) => row.set_role === "drop").map((row) => row.root_set_id),
  ).toEqual([root, root]);
});

test("unilateral pairing resumes after refresh and Arabic workout controls fit a narrow screen", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { logging: true });
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("combobox", { name: "Side", exact: true }).selectOption("left");
  await page.keyboard.press("Escape");
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
  await page.reload();
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Side", exact: true })).toHaveValue("right");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Same as left", exact: true }).click();
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(2);
  expect(backend.tables.set_logs![0]!.pair_id).toBe(backend.tables.set_logs![1]!.pair_id);
  expect(backend.tables.set_logs!.map((r) => r.side)).toEqual(["left", "right"]);
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("combobox", { name: "Side", exact: true }).selectOption("right");
  await trainingFeatures(context, { logging: false });
  await page.reload();
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(3);
  expect(backend.tables.set_logs![2]!.side).toBe("right");
  expect(backend.tables.set_logs![2]!.pair_id).not.toBe(backend.tables.set_logs![0]!.pair_id);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole("link", { name: "Minimize", exact: true }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await page.getByRole("link", { name: /Workout أكمل التمرين/ }).click();
  await expect(page.getByLabel("التكرارات", { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
  await page.screenshot({ path: "artifacts/workout-cards-ar-mobile.png", fullPage: true });
});

test("planned rows keep distinct values and pair repeated exercise slots with independent rest", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    version = crypto.randomUUID(),
    first = crypto.randomUUID(),
    second = crypto.randomUUID();
  backend.tables.program_assignments = [
    { id: crypto.randomUUID(), member_id: userId, program_version_id: version, active: true },
  ];
  backend.tables.program_versions = [
    {
      id: version,
      name: "Repeat slots",
      version: 1,
      weeks: 1,
      items: [first, second].map((id, i) => ({
        id,
        exercise_id: exerciseId,
        week: 1,
        day: 1,
        target_sets: 2,
        target_reps: i ? "12" : "8",
        position: i,
        name_en: "Bench Press",
        name_ar: null,
        muscle: "chest",
        equipment: "barbell",
        logging_mode: "weighted_reps",
        load_convention: "external_total",
      })),
    },
  ];
  await page.goto("/train");
  await page.getByRole("button", { name: "My program", exact: true }).click();
  await page.getByRole("button", { name: "Start this day", exact: true }).click();
  const a = page.locator(`[data-exercise-slot="${version}:${first}"]`),
    b = page.locator(`[data-exercise-slot="${version}:${second}"]`);
  const one = a.getByRole("group", { name: "Planned set 1", exact: true }),
    two = a.getByRole("group", { name: "Planned set 2", exact: true });
  await one.getByLabel("kg", { exact: true }).fill("50");
  await two.getByLabel("kg", { exact: true }).fill("55");
  await two.getByLabel("Reps", { exact: true }).fill("9");
  await page.reload();
  await expect(one.getByLabel("kg", { exact: true })).toHaveValue("50");
  await expect(two.getByLabel("kg", { exact: true })).toHaveValue("55");
  await page.getByRole("button", { name: "Rest settings", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Seconds", { exact: true }).fill("141");
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Rest", exact: true })).toHaveValue("141");
  await b.getByRole("button", { expanded: false }).click();
  await expect(page.getByRole("combobox", { name: "Rest", exact: true })).toHaveValue("90");
  await page.getByRole("combobox", { name: "Rest", exact: true }).selectOption("60");
  await expect(page.getByRole("combobox", { name: "Rest", exact: true })).toHaveValue("60");
  await a.getByRole("button", { expanded: false }).click();
  await expect(page.getByRole("combobox", { name: "Rest", exact: true })).toHaveValue("141");
  await a.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page
    .getByLabel("Superset partner", { exact: true })
    .selectOption(JSON.stringify([exerciseId, `${version}:${second}`]));
  await page.keyboard.press("Escape");
  await expect(a.getByText("A1 · Superset", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
      if (this.name === "workouts" && JSON.stringify(args[0]).includes('"weight":"56"')) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Device storage is full", "QuotaExceededError");
      }
      return original.apply(this, args);
    };
  });
  await two.getByLabel("kg", { exact: true }).fill("56");
  await expect(two.getByRole("alert")).toContainText("Device storage is full");
  await two.getByRole("button", { name: "Complete this set", exact: true }).click();
  await expect(two.getByRole("alert")).toContainText("changed or is not saved");
  expect(backend.tables.set_logs).toHaveLength(0);
  await two.getByLabel("kg", { exact: true }).fill("55");
  await two.getByRole("button", { name: "Complete this set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
  expect(backend.tables.set_logs![0]).toMatchObject({
    reps: 9,
    weight_kg: 55,
    slot_key: `${version}:${first}`,
  });
  await expect(b.getByRole("button", { expanded: true }).first()).toBeVisible();
  const bOne = b.getByRole("group", { name: "Planned set 1", exact: true });
  await bOne.getByLabel("kg", { exact: true }).fill("30");
  await bOne.getByRole("button", { name: "Complete this set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(2);
  expect(backend.tables.set_logs![1]).toMatchObject({
    reps: 12,
    weight_kg: 30,
    slot_key: `${version}:${second}`,
  });
  await expect(one.getByLabel("kg", { exact: true })).toHaveValue("50");
  await expect(page.locator("strong").getByText("1:00", { exact: true })).toBeVisible();
  // The final-seconds treatment follows the actual deadline after adjustments.
  const shorten = page.getByRole("button", { name: "Shorten rest 15 seconds" });
  for (let i = 0; i < 3; i++) await shorten.click();
  await expect(page.locator("[data-rest-final]")).toBeVisible({ timeout: 8000 });
  await page.getByRole("button", { name: "Extend rest 15 seconds" }).click();
  await expect(page.locator("[data-rest-final]")).toHaveCount(0);
  await page.reload();
  await expect(a.getByText("A1 · Superset", { exact: true })).toBeVisible();
  await expect(b.getByText("A2 · Superset", { exact: true })).toBeVisible();
  await page.screenshot({ path: "artifacts/workout-planned-rows-mobile.png", fullPage: true });
});

test("timed planned rows resume their hold after refresh", async ({ page, context }) => {
  const backend = await fakeBackend(context),
    version = crypto.randomUUID(),
    item = crypto.randomUUID();
  backend.tables.exercises![0] = {
    ...backend.tables.exercises![0],
    name_en: "Plank",
    logging_mode: "timed",
    load_convention: "bodyweight",
    equipment: "bodyweight",
  };
  backend.tables.program_assignments = [
    { id: crypto.randomUUID(), member_id: userId, program_version_id: version, active: true },
  ];
  backend.tables.program_versions = [
    {
      id: version,
      name: "Timed plan",
      version: 1,
      weeks: 1,
      items: [
        {
          id: item,
          exercise_id: exerciseId,
          week: 1,
          day: 1,
          target_sets: 1,
          target_reps: "30",
          position: 0,
          name_en: "Plank",
          name_ar: null,
          muscle: "core",
          equipment: "bodyweight",
          logging_mode: "timed",
          load_convention: "bodyweight",
        },
      ],
    },
  ];
  await page.goto("/train");
  await page.getByRole("button", { name: "My program", exact: true }).click();
  await page.getByRole("button", { name: "Start this day", exact: true }).click();
  const row = page.getByRole("group", { name: "Planned set 1", exact: true });
  await row.getByRole("button", { name: "Start hold", exact: true }).click();
  await page.reload();
  await row.getByRole("button", { name: /^Stop hold/ }).click();
  await expect
    .poll(async () => Number(await row.getByLabel("Seconds", { exact: true }).inputValue()))
    .toBeGreaterThan(0);
  await row.getByRole("button", { name: "Complete this set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
  expect(backend.tables.set_logs![0]).toMatchObject({
    reps: null,
    logging_mode: "timed",
    set_role: "working",
  });
  expect(Number(backend.tables.set_logs![0]!.duration_seconds)).toBeGreaterThan(0);
});

test("late previous performance cannot refill a member-cleared draft after refresh", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested = false;
  await context.route("**/rest/v1/set_logs?**", async (route) => {
    const url = new URL(route.request().url());
    if (
      route.request().method() !== "GET" ||
      !url.searchParams.get("select")?.includes("workout_sessions!inner") ||
      url.searchParams.get("exercise_id") !== `eq.${exerciseId}`
    ) {
      await route.fallback();
      return;
    }
    requested = true;
    await gate;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: "86000000-0000-4000-8000-000000000001",
          session_id: "86000000-0000-4000-8000-000000000002",
          exercise_id: exerciseId,
          reps: 8,
          weight_kg: 70,
          duration_seconds: null,
          slot_key: "",
          created_at: "2026-10-01T10:10:00Z",
          workout_sessions: { finished_at: "2026-10-01T11:00:00Z", origin: "native" },
        },
      ]),
    });
  });
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await expect.poll(() => requested).toBe(true);
  await page.getByLabel("Reps", { exact: true }).fill("9");
  await page.getByLabel("kg", { exact: true }).fill("90");
  await page.getByLabel("Reps", { exact: true }).fill("");
  await page.getByLabel("kg", { exact: true }).fill("");
  release();
  await expect(page.getByRole("button", { name: /^Use previous/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Use previous/ })).toBeVisible();
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Add effort (RPE)", exact: true })).toBeVisible();
});

test("previous completed performance remains available after offline refresh", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    session = crypto.randomUUID();
  backend.tables.workout_sessions = [
    {
      id: session,
      member_id: userId,
      title: "Previous workout",
      started_at: "2026-10-01T10:00:00Z",
      finished_at: "2026-10-01T11:00:00Z",
      origin: "native",
    },
  ];
  backend.tables.set_logs = [
    {
      id: crypto.randomUUID(),
      session_id: session,
      member_id: userId,
      exercise_id: exerciseId,
      reps: 8,
      weight_kg: 70,
      duration_seconds: null,
      rpe: 9,
      slot_key: "",
      logging_mode: "weighted_reps",
      load_convention: "external_total",
      set_role: "working",
      side: "bilateral",
      created_at: "2026-10-01T10:10:00Z",
    },
  ];
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Use previous/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add effort (RPE)", exact: true })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: /Use previous.*Cached on device/ })).toBeVisible();
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("70");
});

test("exercise thumbnails open GIFs on demand without changing planned drafts", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    version = crypto.randomUUID();
  await trainingFeatures(context, { guidance: true });
  let gifRequests = 0;
  await context.route("https://media.test.invalid/**", async (route) => {
    if (route.request().url().endsWith(".gif")) gifRequests++;
    await route.fulfill({
      contentType: "image/gif",
      body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"),
    });
  });
  backend.tables.exercises![0] = {
    ...backend.tables.exercises![0],
    editorial_status: "reviewed",
    guidance: { steps_en: "Follow the written setup." },
    media: {
      url: "https://media.test.invalid/bench.gif",
      poster: "https://media.test.invalid/poster.webp",
      author: "Test coach",
      source: "Synthetic test fixture",
      license: "original",
      permission: "Test fixture",
      attribution: "Synthetic test media",
    },
  };
  backend.tables.program_assignments = [
    { id: crypto.randomUUID(), member_id: userId, program_version_id: version, active: true },
  ];
  backend.tables.program_versions = [
    {
      id: version,
      name: "Preview program",
      version: 1,
      weeks: 1,
      items: [
        {
          id: crypto.randomUUID(),
          exercise_id: exerciseId,
          week: 1,
          day: 1,
          position: 0,
          target_sets: 1,
          target_reps: "8",
          name_en: "Frozen Bench",
          name_ar: null,
          muscle: "chest",
          equipment: "barbell",
          logging_mode: "weighted_reps",
          load_convention: "external_total",
        },
      ],
    },
  ];
  await page.goto("/train");
  await page.getByRole("button", { name: "My program", exact: true }).click();
  await expect(page.locator('img[src="https://media.test.invalid/poster.webp"]')).toBeVisible();
  expect(gifRequests).toBe(0);
  await page
    .getByRole("button", { name: "View exercise demonstration: Frozen Bench", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").getByRole("img", { name: /Demonstration of Frozen Bench/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("[data-workout-session]")).toHaveCount(0);
  await page.getByRole("button", { name: "Start this day", exact: true }).click();
  await page.getByLabel("Reps", { exact: true }).fill("7");
  await page.getByLabel("kg", { exact: true }).fill("50");
  await expect(
    page.locator('[data-workout-session] img[src="https://media.test.invalid/poster.webp"]'),
  ).toBeVisible();
  expect(gifRequests).toBe(1);
  await page
    .getByRole("button", { name: "View exercise demonstration: Frozen Bench", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").getByRole("img", { name: /Demonstration of Frozen Bench/ }),
  ).toBeVisible();
  // Browsers may reuse the decoded GIF from the program preview.
  expect(gifRequests).toBeGreaterThanOrEqual(1);
  const playedGifRequests = gifRequests;
  await page.getByRole("button", { name: "Stop animation", exact: true }).click();
  await expect(page.getByRole("dialog").locator('img[src$="bench.gif"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByLabel("Reps", { exact: true })).toHaveValue("7");
  await page.reload();
  await expect(
    page.locator('[data-workout-session] img[src="https://media.test.invalid/poster.webp"]'),
  ).toBeVisible();
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("50");
  expect(gifRequests).toBe(playedGifRequests);
});

test("history details retain all sets and frozen labels with catalogue visuals on demand", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { guidance: true });
  const session = crypto.randomUUID(),
    slot = crypto.randomUUID(),
    hold = crypto.randomUUID();
  const revision = "7455efae41b330c265e7cd4b78dfa848e7ce5ebd";
  backend.tables.exercises![0]!.guidance = {
    text_source: {
      repository: "hasaneyldrm/exercises-dataset",
      revision,
      exercise_id: "0025",
      license: "MIT",
    },
  };
  backend.tables.workout_sessions = [
    {
      id: session,
      member_id: userId,
      title: "Imported training",
      origin: "import",
      started_at: "2026-09-01T10:00:00Z",
      finished_at: "2026-09-01T11:00:00Z",
    },
  ];
  backend.tables.workout_exercises = [
    {
      id: slot,
      session_id: session,
      member_id: userId,
      exercise_id: exerciseId,
      snapshot: {
        name_en: "Old Bench",
        name_ar: null,
        muscle: "chest",
        equipment: "barbell",
        logging_mode: "weighted_reps",
        load_convention: "per_hand",
      },
    },
    {
      id: hold,
      session_id: session,
      member_id: userId,
      exercise_id: "archived-hold",
      snapshot: {
        name_en: "Old hold",
        muscle: "core",
        equipment: "bodyweight",
        logging_mode: "timed",
        load_convention: "bodyweight",
      },
    },
  ];
  backend.tables.set_logs = [
    ...Array.from({ length: 1001 }, (_, i) => ({
      id: crypto.randomUUID(),
      member_id: userId,
      session_id: session,
      exercise_id: exerciseId,
      workout_exercise_id: slot,
      set_number: i + 1,
      set_role: i ? "working" : "warmup",
      logging_mode: "weighted_reps",
      load_convention: "per_hand",
      side: "bilateral",
      reps: i === 1000 ? 22 : 8,
      weight_kg: 60,
      duration_seconds: null,
      rpe: null,
    })),
    {
      id: crypto.randomUUID(),
      member_id: userId,
      session_id: session,
      exercise_id: "archived-hold",
      workout_exercise_id: hold,
      set_number: 1002,
      set_role: "working",
      logging_mode: "timed",
      load_convention: "bodyweight",
      side: "left",
      duration_seconds: 35,
      reps: null,
      weight_kg: null,
      rpe: 7,
    },
    {
      id: crypto.randomUUID(),
      member_id: "unrelated-member",
      session_id: session,
      exercise_id: exerciseId,
      workout_exercise_id: slot,
      set_number: 1003,
      reps: 88888,
    },
  ];
  let gifRequests = 0,
    failOnce = true;
  await context.route(
    `https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/${revision}/**`,
    async (route) => {
      if (route.request().url().endsWith(".gif")) gifRequests++;
      await route.fulfill({
        contentType: "image/gif",
        body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"),
      });
    },
  );
  await context.route("**/rest/v1/set_logs?**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("session_id") === `eq.${session}` && failOnce) {
      failOnce = false;
      return route.fulfill({ status: 400, json: { message: "Details temporarily unavailable" } });
    }
    return route.fallback();
  });
  await page.goto("/train");
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page
    .getByRole("button", { name: "View workout details: Imported training", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Could not load workout details");
  await page.getByRole("button", { name: "Retry details", exact: true }).click();
  const bench = page.getByRole("region", { name: "Old Bench", exact: true });
  await expect(bench.locator("ol > li")).toHaveCount(1001);
  await expect(bench).toContainText("22 reps · 60 kg");
  await expect(bench).toContainText("Weight per dumbbell / hand");
  await expect(bench.locator('img[src*="/images/0025-"]')).toBeVisible();
  await expect(page.getByRole("region", { name: "Old hold", exact: true })).toContainText("35 sec");
  await expect(page.getByText("88888", { exact: false })).toHaveCount(0);
  // A past workout can be shared as a card too.
  await page.getByRole("button", { name: "Share workout", exact: true }).click();
  const shareCard = page.getByRole("dialog", { name: "Your workout card" });
  await expect(shareCard.getByRole("img")).toHaveAttribute("alt", /^Imported training, /);
  await shareCard.getByRole("button", { name: "Close", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(
    (await page
      .getByRole("button", { name: "View workout details: Imported training", exact: true })
      .boundingBox())!.width,
  ).toBeGreaterThan(300);
  await page.screenshot({ path: "artifacts/stitch-history-expanded-390.png" });
  expect(gifRequests).toBe(0);
  await bench
    .getByRole("button", { name: "View exercise demonstration: Old Bench", exact: true })
    .click();
  await expect(page.getByRole("dialog").locator('img[src*="/videos/0025-"]')).toBeVisible();
  await expect.poll(() => gifRequests).toBe(1);
  await expect(page.getByRole("dialog")).toContainText("Gym Visual");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  expect(backend.tables.workout_sessions).toHaveLength(1);
});

test("calculator warm-up role survives refresh with advanced logging disabled", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { logging: false });
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByLabel("kg", { exact: true }).fill("100");
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("button", { name: "Plates & warm-up" }).click();
  await page.getByRole("button", { name: "Generate warm-up sets" }).click();
  await page.getByRole("button", { name: "50 kg × 5", exact: true }).click();
  await page.keyboard.press("Escape");
  await page
    .getByRole("dialog", { name: "Exercise options", exact: true })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("50");
  await page.reload();
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("50");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
  expect(backend.tables.set_logs![0]!.set_role).toBe("warmup");
  expect(backend.tables.set_logs![0]!.weight_kg).toBe(50);
  expect(backend.tables.set_logs![0]!.reps).toBe(5);
});

test("exercise options stays responsive with the full catalogue and searches every superset partner", async ({
  page,
  context,
}, testInfo) => {
  const backend = await fakeBackend(context);
  backend.tables.exercises!.push(
    ...Array.from({ length: 3000 }, (_, index) => ({
      id: crypto.randomUUID(),
      name_en: `Catalogue ${String(index).padStart(4, "0")}`,
      name_ar: `تمرين ${index}`,
      muscle: "back",
      equipment: "barbell",
      active: true,
    })),
  );
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  const client = await context.newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const started = Date.now();
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Exercise options", exact: true });
  await expect(dialog).toBeVisible({ timeout: 5000 });
  const elapsed = Date.now() - started;
  const partner = dialog.getByLabel("Superset partner", { exact: true });
  await expect(partner.getByRole("option")).toHaveCount(101);
  await dialog.getByLabel("Find superset partner", { exact: true }).fill("Catalogue 2999");
  await expect(partner.getByRole("option")).toHaveCount(2);
  await partner.selectOption({ label: "Catalogue 2999" });
  await expect(partner).not.toHaveValue("");
  // Clearing the filter must retain a selected choice outside the first 100.
  await dialog.getByLabel("Find superset partner", { exact: true }).fill("");
  await expect(partner.locator("option:checked")).toHaveText("Catalogue 2999");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel("kg", { exact: true }).fill("62.5");
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await client.detach();
  await page.reload();
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("62.5");
  await testInfo.attach("exercise-options-performance", {
    body: JSON.stringify({
      catalogueSize: backend.tables.exercises!.length,
      cpuSlowdown: 4,
      openMilliseconds: elapsed,
      initiallyRenderedChoices: 100,
    }),
    contentType: "application/json",
  });
  writeFileSync(
    "artifacts/exercise-options-performance.json",
    JSON.stringify(
      {
        catalogueSize: backend.tables.exercises!.length,
        cpuSlowdown: 4,
        openMilliseconds: elapsed,
        initiallyRenderedChoices: 100,
      },
      null,
      2,
    ),
  );
});

test("the session header totals sets, inputs ghost last time and finished exercises collapse to their best set", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await context.route("**/rest/v1/set_logs?**", async (route) => {
    const url = new URL(route.request().url());
    if (
      route.request().method() !== "GET" ||
      !url.searchParams.get("select")?.includes("workout_sessions!inner") ||
      url.searchParams.get("exercise_id") !== `eq.${exerciseId}`
    )
      return route.fallback();
    await route.fulfill({
      json: [
        {
          id: "87000000-0000-4000-8000-000000000001",
          session_id: "87000000-0000-4000-8000-000000000002",
          exercise_id: exerciseId,
          reps: 8,
          weight_kg: 70,
          duration_seconds: null,
          slot_key: "",
          created_at: "2026-10-01T10:10:00Z",
          workout_sessions: { finished_at: "2026-10-01T11:00:00Z", origin: "native" },
        },
      ],
    });
  });
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await expect(page.getByLabel("kg", { exact: true })).toHaveAttribute("placeholder", "70");
  await expect(page.getByLabel("Reps", { exact: true })).toHaveAttribute("placeholder", "8");
  // An untouched set repeats the ghosted 70 × 8; typed reps with a blank weight is bodyweight.
  for (const [kg, reps] of [
    ["", ""],
    ["62.5", "8"],
    ["", "10"],
  ]) {
    await page.getByLabel("kg", { exact: true }).fill(kg!);
    await page.getByLabel("Reps", { exact: true }).fill(reps!);
    await page.getByRole("button", { name: "Log set", exact: true }).click();
  }
  const header = page.locator("[data-workout-session] header");
  await expect(header).toContainText("1060 kg");
  await expect(header).toContainText("3 sets");
  await page.getByRole("button", { name: "Add exercise", exact: true }).click();
  await chooseFromLibrary(page, "Barbell Row");
  const bench = page.getByRole("button", { name: /^Bench Press/ }).first();
  await expect(bench).toHaveAttribute("aria-expanded", "false");
  await expect(bench).toContainText("best 70 kg × 8");
});

test("the rest ring keeps the length its rest started with", async ({ page, context }) => {
  await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByLabel("kg", { exact: true }).fill("60");
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  const ring = page.locator("[data-rest-dock] svg circle").nth(1);
  const filled = async () => Number((await ring.getAttribute("stroke-dasharray"))!.split(" ")[0]);
  await expect.poll(filled).toBeGreaterThan(90);
  // Doubling the slot's rest preference mid-rest must not halve the running ring.
  await page.getByRole("button", { name: "Rest settings", exact: true }).click();
  await page.getByLabel("Seconds", { exact: true }).fill("180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await filled()).toBeGreaterThan(85);
  await page.getByRole("button", { name: "Shorten rest 15 seconds" }).click();
  await expect.poll(filled).toBeLessThan(85);
});

test("plate math, warmups, swapping and shared superset rest", async ({ page, context }) => {
  await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByLabel("kg", { exact: true }).fill("100");
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("button", { name: "Plates & warm-up" }).click();
  await expect(page.getByText("20 + 2 × 40 = 100 kg")).toBeVisible();
  await page.getByRole("button", { name: "Generate warm-up sets" }).click();
  await page.getByRole("button", { name: "50 kg × 5", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("kg", { exact: true })).toHaveValue("50");
  await page.getByLabel("Superset partner").selectOption({ label: "Barbell Row" });
  await page
    .getByRole("dialog", { name: "Exercise options", exact: true })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Barbell Row/ }).first()).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.getByLabel("Reps", { exact: true }).fill("5");
  await page.getByLabel("kg", { exact: true }).fill("40");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Bench Press/ }).first()).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(page.locator("strong").getByText("1:30", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("button", { name: "Swap exercise", exact: true }).click();
  await chooseFromLibrary(page, "Barbell Row");
  await expect(page.getByRole("button", { name: /^Barbell Row/ }).first()).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("Phase 4 muscle starting points preview guidance and respect equipment filters", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { guidance: true, logging: true });
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByRole("button", { name: "Add exercise", exact: true }).click();
  const picker = page.locator("[data-stitch-exercise-picker]");
  await picker.getByRole("button", { name: "Browse by muscle", exact: true }).click();
  await picker
    .getByRole("group", { name: "Muscle", exact: true })
    .getByRole("button", { name: "Chest", exact: true })
    .click();
  const suggestions = picker.getByRole("region", { name: "Muscle starting points", exact: true });
  await expect(suggestions.getByRole("button", { name: "Bench Press", exact: true })).toBeVisible();
  await suggestions.getByRole("button", { name: "Bench Press", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bench Press", exact: true })).toBeVisible();
  await page.getByRole("dialog").last().getByRole("button", { name: "Close", exact: true }).click();
  await picker
    .getByRole("group", { name: "Equipment", exact: true })
    .getByRole("button", { name: "Barbell", exact: true })
    .click();
  await expect(suggestions.getByRole("button", { name: "Bench Press", exact: true })).toBeVisible();
  await picker
    .getByRole("searchbox", { name: "Search exercises", exact: true })
    .fill("Barbell Row");
  await expect(suggestions).toHaveCount(0);
  await page.screenshot({ path: "artifacts/phase4-muscle-discovery.png" });
  expect(backend.tables.set_logs).toHaveLength(0);
});

test("full exercise catalogue can page, search Arabic and keep cardio out of strength sets", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { guidance: true, logging: true });
  const reference = JSON.parse(readFileSync("public/data/exercise-reference.json", "utf8")) as {
    exercises: {
      id: string;
      name: string;
      target: string;
      equipment: string;
      steps_en: string[];
    }[];
  };
  const arabic = JSON.parse(readFileSync("public/data/exercise-arabic.json", "utf8")) as {
    exercises: { id: string; name_ar: string; steps_ar: string[] }[];
  };
  backend.tables.exercises!.push(
    ...reference.exercises.map((e, n) => ({
      id: `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      name_en: e.name,
      name_ar: arabic.exercises[n]!.name_ar,
      muscle: e.target,
      equipment: e.equipment,
      equipment_tags: [e.equipment],
      active: true,
      logging_mode: "bodyweight_reps",
      load_convention: "bodyweight",
      editorial_status: "needs_review",
      guidance: {
        steps_en: e.steps_en.join("\n"),
        steps_ar: arabic.exercises[n]!.steps_ar.join("\n"),
        translation: { status: "machine_draft" },
        catalogue_kind: e.target === "cardiovascular system" ? "cardio" : "strength",
      },
    })),
  );
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByRole("button", { name: "Add exercise", exact: true }).click();
  const library = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Exercise library", exact: true }) });
  await library
    .getByRole("navigation", { name: "Exercise views", exact: true })
    .getByRole("button", { name: "All", exact: true })
    .click();
  await expect(
    library.getByRole("list", { name: "Exercise results", exact: true }).locator(":scope > li"),
  ).toHaveCount(12);
  await library.getByRole("button", { name: /Show more exercises/ }).click();
  await expect(
    library.getByRole("list", { name: "Exercise results", exact: true }).locator(":scope > li"),
  ).toHaveCount(24);
  const last = arabic.exercises.at(-1)!;
  await library
    .getByRole("searchbox", { name: "Search exercises", exact: true })
    .fill(last.name_ar);
  await expect(
    library.getByRole("button", { name: new RegExp(`^${reference.exercises.at(-1)!.name}`, "i") }),
  ).toBeVisible();
  await library
    .getByRole("searchbox", { name: "Search exercises", exact: true })
    .fill("stationary bike walk");
  await expect(
    library.getByRole("list", { name: "Exercise results", exact: true }).getByRole("listitem"),
  ).toHaveCount(0);
  await expect(
    library.getByRole("button", { name: "Insert selected exercises", exact: true }),
  ).toBeDisabled();
  await expect(library.getByText(/Cardio activities are logged separately/)).toBeVisible();
  expect(backend.tables.set_logs).toHaveLength(0);
});

for (const locale of ["en", "ar"] as const) {
  test(`guidance and finish actions stay reachable on small screens in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    await trainingFeatures(context, { guidance: true, logging: true });
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    backend.tables.exercises![0] = {
      ...backend.tables.exercises![0],
      editorial_status: "reviewed",
      guidance: {
        steps_en: Array.from(
          { length: 24 },
          (_, i) => `Step ${i + 1}: follow the written setup.`,
        ).join("\n"),
        steps_ar: Array.from({ length: 24 }, (_, i) => `خطوة ${i + 1}: اتبع تعليمات الإعداد.`).join(
          "\n",
        ),
        cues_en: "Keep a controlled movement.",
        cues_ar: "تحكم في الحركة.",
        mistakes_en: "Avoid rushing.",
        mistakes_ar: "تجنب التسرع.",
      },
    };
    let alternativesAvailable = false;
    await context.route("**/rest/v1/exercise_alternatives?*", (route) =>
      route.fulfill(
        alternativesAvailable ? { json: [] } : { status: 400, json: { message: "Unavailable" } },
      ),
    );
    await page.setViewportSize({ width: 320, height: 420 });
    await page.goto("/train");
    await page
      .getByRole("button", { name: l("Start workout", "ابدأ التمرين"), exact: true })
      .click();
    await page
      .getByRole("button", { name: l("Exercise options", "خيارات التمرين"), exact: true })
      .click();
    await page
      .getByRole("button", { name: l("Instructions", "طريقة الأداء"), exact: true })
      .click();
    const guidance = page.locator("[data-stitch-exercise-detail]");
    const back = guidance.getByRole("button", {
      name: l("Return to workout", "العودة إلى التمرين"),
      exact: true,
    });
    await expect(back).toBeInViewport();
    await guidance.locator("[data-exercise-guidance-scroll]").evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const retry = guidance.getByRole("button", {
      name: l("Retry alternatives", "إعادة تحميل البدائل"),
      exact: true,
    });
    await expect(retry).toBeVisible({ timeout: 15000 });
    alternativesAvailable = true;
    await retry.click();
    await expect(guidance).toContainText(
      l("No coach-approved alternatives listed.", "لا توجد بدائل معتمدة حالياً."),
    );
    await expect(
      guidance.getByRole("heading", { name: l("Execution cues", "إرشادات الأداء"), exact: true }),
    ).toBeVisible();
    await expect(back).toBeInViewport();
    expect(
      await guidance.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
    await guidance.screenshot({ path: `artifacts/guidance-small-${locale}.png` });
    await back.click();
    await page.getByLabel("kg", { exact: true }).fill("25.5");
    await page.getByLabel(l("Reps", "التكرارات"), { exact: true }).fill("8");
    await page.getByRole("button", { name: l("Log set", "سجّل"), exact: true }).click();
    await page
      .getByRole("button", { name: l("Finish workout", "إنهاء التمرين"), exact: true })
      .click();
    const review = page.getByRole("dialog");
    const save = review.getByRole("button", {
      name: l("Save workout", "حفظ التمرين"),
      exact: true,
    });
    await expect(save).toBeInViewport();
    await review.locator("[data-workout-review-scroll]").evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(save).toBeInViewport();
    await expect(review).toContainText("204 kg");
    expect(
      await review.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
    await review.screenshot({ path: `artifacts/finish-small-${locale}.png` });
    await review.getByRole("button", { name: l("Cancel", "تراجع"), exact: true }).click();
    await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
    expect(backend.tables.workout_sessions![0]!.finished_at).toBeFalsy();
    // A failed local finish must retain both the review and the original logged set.
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
        if (this.name === "workouts" && args[0]?.phase === "finishing") {
          IDBObjectStore.prototype.put = original;
          throw new DOMException("Device storage is full", "QuotaExceededError");
        }
        return original.apply(this, args);
      };
    });
    await page
      .getByRole("button", { name: l("Finish workout", "إنهاء التمرين"), exact: true })
      .click();
    await save.click();
    await expect(review.getByRole("alert")).toContainText("Device storage is full");
    await expect(review.getByRole("alert")).toBeInViewport();
    expect(backend.tables.workout_sessions![0]!.finished_at).toBeFalsy();
    await save.click();
    await expect(
      page.getByRole("button", { name: l("Start workout", "ابدأ التمرين"), exact: true }),
    ).toBeVisible();
    expect(backend.tables.set_logs).toHaveLength(1);
    expect(backend.tables.workout_sessions![0]!.finished_at).toBeTruthy();
    const complete = page.locator("[data-workout-complete]");
    await expect(complete).toContainText("204 kg");
    await expect(complete).toContainText(
      l("Workout complete · synced", "اكتمل التمرين · تمت المزامنة"),
    );
    await page.reload();
    await expect(complete).toContainText("204 kg");
    for (const size of [
      { width: 320, height: 420 },
      { width: 390, height: 844 },
      { width: 1280, height: 900 },
    ]) {
      await page.setViewportSize(size);
      expect(
        await complete.evaluate((element) => element.scrollWidth - element.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await complete.screenshot({ path: `artifacts/workout-complete-${locale}.png` });
    await complete
      .getByRole("link", { name: l("View completed workout", "عرض التمرين المكتمل"), exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`session=${backend.tables.workout_sessions![0]!.id}`));
    await page.goto("/train");
    await complete
      .getByRole("button", { name: l("Dismiss summary", "إغلاق الملخص"), exact: true })
      .click();
    await page.reload();
    await expect(complete).toHaveCount(0);
    expect(backend.tables.set_logs).toHaveLength(1);
  });
}

test("program completion stays visible without changing the selected training section", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const version = crypto.randomUUID();
  backend.tables.program_assignments = [
    { id: crypto.randomUUID(), member_id: userId, program_version_id: version, active: true },
  ];
  backend.tables.program_versions = [
    {
      id: version,
      name: "Completion regression",
      version: 1,
      weeks: 1,
      items: [
        {
          id: crypto.randomUUID(),
          exercise_id: exerciseId,
          week: 1,
          day: 1,
          position: 0,
          target_sets: 1,
          target_reps: "8",
          name_en: "Bench Press",
          name_ar: "ضغط الصدر",
          muscle: "chest",
          equipment: "barbell",
          logging_mode: "weighted_reps",
          load_convention: "external_total",
        },
      ],
    },
  ];
  await page.goto("/train?section=program");
  await page.getByRole("button", { name: "Start this day", exact: true }).click();
  const row = page.getByRole("group", { name: "Planned set 1", exact: true });
  await row.getByLabel("kg", { exact: true }).fill("50");
  await row.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Log set 1", exact: true }).click();
  await page.getByRole("button", { name: "Finish workout", exact: true }).click();
  await page.getByRole("button", { name: "Save workout", exact: true }).click();
  const complete = page.locator("[data-workout-complete]");
  await expect(complete).toContainText("400 kg");
  await expect(
    page
      .getByRole("navigation", { name: "Training sections", exact: true })
      .getByRole("button", { name: "My program", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(complete).toContainText("400 kg");
  const explanation = complete.locator("details");
  await expect(explanation).not.toHaveAttribute("open", "");
  await explanation.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(explanation).toHaveAttribute("open", "");
  await expect(explanation.getByText(/Volume includes working and drop segments/)).toBeVisible();
  expect(backend.tables.workout_sessions).toHaveLength(1);
  expect(backend.tables.set_logs).toHaveLength(1);
});

test("offline finish waits for server acceptance before showing the durable completion summary", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 })
    .toBe(true);
  await context.setOffline(true);
  await page.getByLabel("kg", { exact: true }).fill("100");
  await page.getByLabel("Reps", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await page.getByRole("button", { name: "Finish workout", exact: true }).click();
  await page.getByRole("button", { name: "Save workout", exact: true }).click();
  await expect(
    page.getByText(
      "Workout saved. Waiting for the server to confirm. Rewards update after confirmation.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.locator("[data-workout-complete]")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-workout-complete]")).toHaveCount(0);
  expect(backend.tables.set_logs).toHaveLength(0);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("[data-workout-complete]")).toContainText("500 kg");
  await expect
    .poll(() => backend.tables.workout_sessions!.filter((row) => row.finished_at).length)
    .toBe(1);
  const id = backend.tables.workout_sessions![0]!.id;
  await page.reload();
  await expect(page.locator("[data-workout-complete]")).toContainText("500 kg");
  expect(backend.tables.set_logs).toHaveLength(1);
  expect(backend.tables.workout_sessions).toHaveLength(1);
  expect(backend.tables.workout_sessions![0]!.id).toBe(id);
});

test("Train lists recent workouts with their exercises and repeats one", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const exercise = backend.tables.exercises!.find((e) => e.id === exerciseId)!;
  const sessionId = "00000000-0000-4000-8000-000000071000";
  backend.tables.workout_sessions = [
    {
      id: sessionId,
      member_id: userId,
      title: "Upper strength",
      origin: "native",
      started_at: "2026-11-20T09:00:00Z",
      finished_at: "2026-11-20T09:45:00Z",
    },
  ];
  const slotId = crypto.randomUUID();
  backend.tables.workout_exercises = [
    {
      id: slotId,
      member_id: userId,
      session_id: sessionId,
      exercise_id: exerciseId,
      snapshot: exercise,
    },
  ];
  backend.tables.set_logs = [1, 2].map((set_number) => ({
    id: crypto.randomUUID(),
    member_id: userId,
    session_id: sessionId,
    workout_exercise_id: slotId,
    exercise_id: exerciseId,
    set_number,
    reps: 8,
    weight_kg: 50,
    set_role: "working",
    side: "bilateral",
    logging_mode: "weighted_reps",
    load_convention: "external_total",
    created_at: "2026-11-20T09:10:00Z",
  }));
  await page.goto("/train");
  const recent = page.getByRole("region", { name: "Recent workouts" });
  await expect(recent.getByText("Upper strength")).toBeVisible();
  await expect(recent).toContainText(String(exercise.name_en));
  await recent.getByRole("button", { name: "Repeat workout", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Upper strength · Repeat", exact: true }),
  ).toBeVisible();
});

test("workout names are set in the session, changed mid-workout and renamed in history", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByRole("button", { name: "Rename workout", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Workout name", { exact: true }).fill("  Push day  ");
  await page.getByRole("dialog").getByRole("button", { name: "Save name", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Push day", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Rename workout", exact: true }).click();
  const sheet = page.getByRole("dialog");
  const field = sheet.getByLabel("Workout name", { exact: true });
  await expect(field).toHaveValue("Push day");
  await field.fill("   ");
  await sheet.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(sheet.getByRole("alert")).toContainText("1–80");
  await field.fill("Upper A");
  await sheet.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Upper A", exact: true })).toBeVisible();
  await page.getByLabel("kg", { exact: true }).fill("60");
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await page.getByRole("button", { name: "Finish workout", exact: true }).click();
  await page.getByRole("button", { name: "Save workout", exact: true }).click();
  await expect
    .poll(() =>
      backend.tables.workout_sessions!.filter((row) => row.finished_at).map((row) => row.title),
    )
    .toEqual(["Upper A"]);
  await page.goto("/train?section=history");
  await page.getByRole("button", { name: "Rename workout: Upper A", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Workout name", { exact: true }).fill("Upper A heavy");
  await page.getByRole("dialog").getByRole("button", { name: "Save name", exact: true }).click();
  await expect.poll(() => backend.tables.workout_sessions![0]!.title).toBe("Upper A heavy");
  await expect(page.getByText("Upper A heavy", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Rename workout: Upper A heavy", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save name", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(
    "Connect to the internet to rename this workout.",
  );
  await context.setOffline(false);
});

test("a past workout can be posted to the feed from history", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { social: true });
  const shares: Row[] = [];
  await context.route("**/rest/v1/rpc/feed_action", (route) => {
    shares.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: crypto.randomUUID() } });
  });
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByLabel("kg", { exact: true }).fill("60");
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await page.getByRole("button", { name: "Finish workout", exact: true }).click();
  await page.getByRole("button", { name: "Save workout", exact: true }).click();
  await expect
    .poll(() => backend.tables.workout_sessions!.find((r) => r.finished_at)?.id)
    .toBeTruthy();
  const session = String(backend.tables.workout_sessions!.find((r) => r.finished_at)!.id);
  await page.goto(`/train?section=history&session=${session}`);
  const post = page.getByRole("button", { name: "Post to feed", exact: true });
  await expect(post).toBeVisible();
  await post.click();
  const posting = page.getByRole("dialog", { name: "Post this workout" });
  await posting.getByRole("button", { name: "Post", exact: true }).click();
  await expect(posting.getByText("Posted.")).toBeVisible();
  expect(shares).toEqual([{ _op: "share", _data: { session_id: session, audience: "friends" } }]);
});

test("an unnamed workout is saved with the muscles it trained", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByLabel("kg", { exact: true }).fill("60");
  await page.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  const title = await page.getByRole("heading", { level: 1 }).innerText();
  expect(title).not.toBe("Workout");
  await page.getByRole("button", { name: "Finish workout", exact: true }).click();
  await page.getByRole("button", { name: "Save workout", exact: true }).click();
  await expect
    .poll(() => backend.tables.workout_sessions!.find((row) => row.finished_at)?.title)
    .toBe(title);
});

test("exercise guidance and timed working sets survive reload", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { guidance: true, logging: true });
  backend.tables.exercises![1] = {
    ...backend.tables.exercises![1],
    name_en: "Plank",
    equipment: "bodyweight",
    equipment_tags: ["bodyweight"],
    logging_mode: "timed",
    load_convention: "bodyweight",
    editorial_status: "reviewed",
    guidance: {
      steps_en: "Keep a steady position.\nBreathe normally.",
      steps_ar: "حافظ على الثبات.",
    },
  };
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByRole("button", { name: "Add exercise", exact: true }).click();
  await chooseFromLibrary(page, "Plank");
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("button", { name: "Instructions", exact: true }).click();
  await expect(page.getByText("Breathe normally.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByLabel("Seconds", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Add effort (RPE)", exact: true }).click();
  await page.getByLabel("RPE 1–10", { exact: true }).fill("7");
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs!.length).toBe(1);
  expect(backend.tables.set_logs![0]).toMatchObject({
    reps: null,
    duration_seconds: 30,
    logging_mode: "timed",
    set_role: "working",
  });
  await page.reload();
  await expect(
    page.getByRole("list", { name: "Completed sets" }).getByText("30s", { exact: true }),
  ).toBeVisible();
});

test("Strong CSV preview requires review and import is duplicate safe", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { imports: true });
  await page.goto("/profile?section=privacy");
  const csv =
    "Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Seconds,Notes\n2026-10-20 10:00:00,Imported bench,Bench Press,1,40,10,,steady";
  await page
    .getByLabel("Workout CSV file", { exact: true })
    .setInputFiles({ name: "strong.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByRole("button", { name: "4. Import", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Review import", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "I reviewed mapping and existing history for overlapping workouts. Similar workouts are not automatically merged.",
      exact: true,
    })
    .check();
  await page.getByRole("button", { name: "Continue to import", exact: true }).click();
  backend.loseImportResponse();
  await page.getByRole("button", { name: "Confirm import / retry", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Accepted chunks remain saved");
  await expect(page.getByRole("button", { name: "2. Mapping", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Confirm import / retry", exact: true }).click();
  await expect(page.getByText("Import complete:", { exact: false })).toBeVisible();
  expect(backend.tables.workout_sessions).toHaveLength(1);
  expect(backend.tables.workout_sessions![0]!.origin).toBe("import");
  await page.getByRole("button", { name: "Reset preview", exact: true }).click();
  await page
    .getByLabel("Workout CSV file", { exact: true })
    .setInputFiles({ name: "strong-again.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Review import", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "I reviewed mapping and existing history for overlapping workouts. Similar workouts are not automatically merged.",
      exact: true,
    })
    .check();
  await page.getByRole("button", { name: "Continue to import", exact: true }).click();
  await page.getByRole("button", { name: "Confirm import / retry", exact: true }).click();
  await expect(page.getByText("1 duplicates skipped", { exact: false })).toBeVisible();
  expect(backend.tables.workout_sessions).toHaveLength(1);
  expect(backend.tables.xp_events ?? []).toHaveLength(0);
});

test("import exclusions require fresh review and receipt retries preserve reviewed undo", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { imports: true });
  let receiptUnavailable = true;
  let undoCalls = 0;
  let blockReceiptReads = false;
  await context.route("**/rest/v1/rpc/get_import_batch_outcome", async (route) => {
    // The initial commit needs its durable receipt; simulate a later read failure.
    if (blockReceiptReads && receiptUnavailable) {
      await route.fulfill({ status: 503, json: { message: "Receipt temporarily unavailable" } });
      return;
    }
    await route.fallback();
  });
  await context.route("**/rest/v1/rpc/undo_training_import", async (route) => {
    expect(route.request().postDataJSON()._batch).toBe(backend.tables.import_batches![0]!.id);
    undoCalls++;
    await route.fulfill({ json: { removed: 0, edited: 1 } });
  });
  await page.goto("/profile?section=privacy");
  const csv =
    "Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Seconds,Notes\n2026-10-20 10:00:00,Partial import,Bench Press,1,40,10,,steady\n2026-10-20 10:00:00,Partial import,Occupied press,2,20,8,,review";
  await page
    .getByLabel("Workout CSV file", { exact: true })
    .setInputFiles({ name: "partial.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByRole("button", { name: "Review import", exact: true })).toBeDisabled();
  await page.getByRole("combobox", { name: "Occupied press", exact: true }).selectOption("skip");
  await page.getByRole("button", { name: "Review import", exact: true }).click();
  const consent = page.getByRole("checkbox", {
    name: "I reviewed mapping and existing history for overlapping workouts. Similar workouts are not automatically merged.",
    exact: true,
  });
  await consent.check();
  await expect(
    page.getByRole("button", { name: "Continue to import", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("checkbox", { name: "I accept the listed exclusions / unknown times.", exact: true })
    .check();
  await page.getByRole("button", { name: "2. Mapping", exact: true }).click();
  await page.getByRole("combobox", { name: "Bench Press", exact: true }).selectOption("skip");
  await expect(page.getByRole("button", { name: "Review import", exact: true })).toBeDisabled();
  await page.getByRole("combobox", { name: "Bench Press", exact: true }).selectOption(exerciseId);
  await page.getByRole("button", { name: "Review import", exact: true }).click();
  await expect(consent).not.toBeChecked();
  await consent.check();
  await page.getByRole("button", { name: "Continue to import", exact: true }).click();
  await page.getByRole("button", { name: "Confirm import / retry", exact: true }).click();
  await expect(page.getByText("Import complete: 1 added", { exact: false })).toBeVisible();
  expect(backend.tables.set_logs).toHaveLength(1);
  expect(backend.tables.workout_sessions![0]!.origin).toBe("import");
  expect(backend.tables.xp_events ?? []).toHaveLength(0);
  blockReceiptReads = true;
  await page.getByText("Recent import receipts", { exact: true }).click();
  await page.getByText("Durable outcome", { exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Receipt unavailable; retry when connected." }),
  ).toBeVisible({ timeout: 15000 });
  receiptUnavailable = false;
  await page.getByRole("button", { name: "Retry receipt", exact: true }).click();
  await expect(
    page.getByText("1 accepted · 0 duplicates skipped · 1 chunks", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo unchanged workouts", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Keep editing", exact: true }).click();
  expect(undoCalls).toBe(0);
  await page.getByRole("button", { name: "Undo unchanged workouts", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm changes", exact: true })
    .click();
  await expect(page.getByText("1 edited workouts retained", { exact: false })).toBeVisible();
  expect(undoCalls).toBe(1);
  expect(backend.tables.workout_sessions).toHaveLength(1);
});

test("multi-chunk import retry reports the durable total across acknowledged and uncertain chunks", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { imports: true });
  await page.goto("/profile?section=privacy");
  const csv =
    "Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Seconds,Notes\n" +
    Array.from(
      { length: 101 },
      (_, i) => `2026-10-20 10:00:00,Import session ${i},Bench Press,1,40,10,,steady`,
    ).join("\n");
  await page
    .getByLabel("Workout CSV file", { exact: true })
    .setInputFiles({ name: "sessions.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Review import", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "I reviewed mapping and existing history for overlapping workouts. Similar workouts are not automatically merged.",
      exact: true,
    })
    .check();
  await page.getByRole("button", { name: "Continue to import", exact: true }).click();
  backend.loseImportResponse(2);
  await page.getByRole("button", { name: "Confirm import / retry", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Accepted chunks remain saved");
  expect(backend.tables.workout_sessions).toHaveLength(101);
  await page.getByRole("button", { name: "Confirm import / retry", exact: true }).click();
  await expect(page.getByText("Import complete: 101 added", { exact: false })).toBeVisible();
  expect(backend.tables.workout_sessions).toHaveLength(101);
  await expect(page.getByText("2 durably recorded chunks", { exact: true })).toBeVisible();
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/import-receipt-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
});

test("imperial logger stores kg and shows lb plate tools", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  backend.tables.profiles![0]!.units = "imperial";
  await page.goto("/train");
  await page.getByRole("button", { name: "Start workout", exact: true }).click();
  await page.getByLabel("Reps", { exact: true }).fill("5");
  await page.getByLabel("lb", { exact: true }).fill("225");
  await page.getByRole("button", { name: "Exercise options", exact: true }).click();
  await page.getByRole("button", { name: "Plates & warm-up" }).click();
  await expect(page.getByText("45 + 2 \u00d7 90 = 225 lb")).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("dialog", { name: "Exercise options", exact: true })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page.getByRole("button", { name: "Log set", exact: true }).click();
  await expect.poll(() => backend.tables.set_logs?.[0]?.weight_kg).toBe(102.06);
});

test("assigned program retains its frozen exercises after reload", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  const version = crypto.randomUUID();
  backend.tables.exercises![0]!.active = false;
  backend.tables.exercises![0]!.name_en = "Edited draft exercise";
  backend.tables.program_assignments = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      program_version_id: version,
      active: true,
      created_at: new Date().toISOString(),
    },
  ];
  backend.tables.program_versions = [
    {
      id: version,
      program_id: crypto.randomUUID(),
      version: 7,
      name: "Frozen Routine",
      description: null,
      weeks: 2,
      created_by: userId,
      created_at: new Date().toISOString(),
      items: [
        {
          id: crypto.randomUUID(),
          exercise_id: exerciseId,
          week: 1,
          day: 1,
          target_sets: 3,
          target_reps: "8",
          position: 0,
          name_en: "Frozen Bench",
          name_ar: null,
          muscle: "chest",
          equipment: "barbell",
        },
      ],
    },
  ];
  await page.goto("/train");
  await page.getByRole("button", { name: "My program", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Frozen Routine", exact: true })).toBeVisible();
  await expect(page.getByText("Program version 7", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Start this day", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Frozen Bench/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.reload();
  await expect(page.getByRole("button", { name: /^Frozen Bench/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("weekly cardio target tracks this week and remembers the member's choice", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await trainingFeatures(context, { cardio: true });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const run = (minutes: number) => ({
    id: crypto.randomUUID(),
    member_id: userId,
    revision: 1,
    activity: "run",
    log_date: today,
    duration_seconds: minutes * 60,
    distance_m: null,
    incline_pct: null,
    resistance: null,
    heart_rate: null,
    notes: "",
    intervals: null,
    deleted_at: null,
  });
  const history = [run(30), run(15)];
  await context.route("**/rest/v1/rpc/get_cardio_history", (route) =>
    route.fulfill({ json: history }),
  );
  await page.goto("/train?section=cardio");
  const target = page.locator("[data-cardio-target]:visible");
  await expect(target).toContainText("45 / 150 min this week");
  await expect(target).toContainText("105 min to go");
  await target.getByRole("combobox", { name: "Minutes per week" }).selectOption("60");
  await expect(target).toContainText("45 / 60 min this week");
  await page.reload();
  await expect(page.locator("[data-cardio-target]:visible")).toContainText("45 / 60 min this week");
  await page
    .locator("[data-cardio-target]:visible")
    .getByRole("combobox", { name: "Minutes per week" })
    .selectOption("90");
  await expect(page.locator("[data-cardio-target]:visible")).toContainText("45 min to go");
});
