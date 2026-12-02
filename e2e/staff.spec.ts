import { test, expect, type Locator } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import {
  userId,
  exerciseId,
  secondExercise,
  user,
  type Row,
  fakeBackend,
} from "./support/fake-backend";
import {
  seedAdminPods,
  seedPvReviews,
  seedProgramEditor,
  mockProgramEditor,
  trainingFeatures,
} from "./support/helpers";

test("workspace preferences cannot expose staff navigation to a member", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "member" }];
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/today");
  await expect(page.locator("aside [data-workspace-navigation]")).toHaveAttribute(
    "data-workspace-navigation",
    "fitness",
  );
  await page.evaluate(() => {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith("pf-workspace:")) sessionStorage.setItem(key, "staff");
  });
  await page.goto("/profile");
  await expect(page.locator("[data-studio-shell]")).toHaveAttribute("data-workspace", "fitness");
  await expect(page.getByRole("button", { name: /^Workspace:/ })).toHaveCount(0);
  await expect(page.locator('aside a[href^="/admin/"]')).toHaveCount(0);
  await page.goto("/admin/members");
  await expect(page.getByRole("link", { name: "Return to My Fitness", exact: true })).toBeVisible();
  await expect(page.locator('aside a[href^="/admin/"]')).toHaveCount(0);
  await page.getByRole("link", { name: "Return to My Fitness", exact: true }).click();
  await expect(page.locator("[data-studio-shell]")).toHaveAttribute("data-workspace", "fitness");
});

test("workspace switching respects unsaved staff review drafts", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  seedPvReviews(backend);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/admin/pv");
  await page
    .getByRole("region", { name: "Claim review table", exact: true })
    .getByRole("button")
    .first()
    .click();
  const reason = page
    .getByRole("dialog", { name: "Claim review", exact: true })
    .getByLabel("Decision reason", { exact: true });
  await reason.fill("Keep this synthetic draft while changing workspace.");
  const switchToFitness = async () => {
    await page.getByRole("button", { name: "Workspace: Staff Workspace", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "My Fitness", exact: true }).click();
  };
  // Selection follows accepted navigation, so cancelling the guard cannot change menus.
  await switchToFitness();
  const guard = page.getByRole("alertdialog", { name: "Unsaved admin drafts", exact: true });
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(page.locator("[data-studio-shell]")).toHaveAttribute("data-workspace", "staff");
  await expect(reason).toHaveValue("Keep this synthetic draft while changing workspace.");
  await switchToFitness();
  await guard.getByRole("button", { name: "Discard and continue", exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.locator("[data-studio-shell]")).toHaveAttribute("data-workspace", "fitness");
  expect(backend.tables.pv_ledger).toHaveLength(0);
});

test("coach workspace offers existing member management without admin destinations", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "coach" }];
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/today");
  await page.getByRole("button", { name: "Workspace: My Fitness", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Staff Workspace", exact: true }).click();
  await expect(page).toHaveURL(/\/members$/);
  await expect(page.locator("aside [data-workspace-navigation]").getByRole("link")).toHaveCount(1);
  await expect(page.locator('aside a[href="/members"]')).toBeVisible();
  await expect(page.locator('aside a[href^="/admin/"]')).toHaveCount(0);
});

for (const locale of ["en", "ar"] as const) {
  test(`workspace navigation keeps its order and shared settings context in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    seedAdminPods(backend);
    seedPvReviews(backend);
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/today");
    const shell = page.locator("[data-studio-shell]");
    const side = page.locator("aside [data-workspace-navigation]");
    const hrefs = (node: Locator) =>
      node
        .getByRole("link")
        .evaluateAll((links) =>
          links.map((link) => new URL((link as HTMLAnchorElement).href).pathname),
        );
    const fitness = ["/today", "/train", "/nutrition", "/progress", "/rewards"];
    await expect.poll(() => hrefs(side)).toEqual(fitness);
    const footerY = (await page.locator("aside [data-workspace-utilities]").boundingBox())!.y;
    await side.locator('a[href="/nutrition"]').click();
    await expect.poll(() => hrefs(side)).toEqual(fitness);
    await page
      .locator("[data-app-toolbar]")
      .getByRole("link", { name: l("Profile", "الملف"), exact: true })
      .click();
    await expect(shell).toHaveAttribute("data-workspace", "fitness");
    await page
      .getByRole("button", {
        name: `${l("Workspace", "مساحة العمل")}: ${l("My Fitness", "لياقتي")}`,
        exact: true,
      })
      .click();
    await page
      .getByRole("menuitemradio", { name: l("Staff Workspace", "مساحة عمل الفريق"), exact: true })
      .click();
    await expect(page).toHaveURL(/admin\/analytics/);
    const staff = [
      "/admin/analytics",
      "/admin/members",
      "/admin/programs",
      "/admin/exercises",
      "/admin/pods",
      "/admin/pv",
      "/admin/shop",
      "/admin/invites",
      "/admin/targets",
      "/members",
    ];
    await expect.poll(() => hrefs(side)).toEqual(staff);
    await expect(side.locator('a[href="/admin/analytics"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
    // Active text must differ from muted destinations even when utility classes collide.
    await expect
      .poll(async () => {
        const current = await side
          .locator('a[href="/admin/analytics"]')
          .evaluate((node) => getComputedStyle(node).color);
        const inactive = await side
          .locator('a[href="/admin/members"]')
          .evaluate((node) => getComputedStyle(node).color);
        return current !== inactive;
      })
      .toBe(true);
    expect(
      Math.abs((await page.locator("aside [data-workspace-utilities]").boundingBox())!.y - footerY),
    ).toBeLessThan(1);
    await side.locator('a[href="/admin/members"]').click();
    await expect.poll(() => hrefs(side)).toEqual(staff);
    await page.locator("aside [data-workspace-utilities]").getByRole("link").click();
    await expect(shell).toHaveAttribute("data-workspace", "staff");
    await page.reload();
    await expect.poll(() => hrefs(side)).toEqual(staff);
    await page.setViewportSize({ width: 390, height: 850 });
    const menu = page.getByRole("button", { name: l("Menu", "القائمة"), exact: true });
    await menu.click();
    const drawer = page.getByRole("dialog", { name: l("Menu", "القائمة"), exact: true });
    await expect.poll(() => hrefs(drawer.locator("[data-workspace-navigation]"))).toEqual(staff);
    await drawer.locator('a[href="/admin/members"]').click();
    await expect(drawer).toHaveCount(0);
    await expect
      .poll(() =>
        hrefs(
          page.getByRole("navigation", {
            name: l("Primary navigation", "التنقل الرئيسي"),
            exact: true,
          }),
        ),
      )
      .toEqual(staff.slice(0, 5));
    await menu.click();
    await page.setViewportSize({ width: 900, height: 850 });
    await expect(drawer).toHaveCount(0);
    await expect(page.locator("aside")).toHaveCSS("width", "88px");
    await expect.poll(() => hrefs(side)).toEqual(staff);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator("aside")).toHaveCSS("width", "240px");
    await page.screenshot({ path: `artifacts/workspace-staff-${locale}.png` });
  });

  test(`workout focus can return to Train and resume the same draft in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.goto("/train");
    await page
      .getByRole("button", { name: l("Start workout", "ابدأ التمرين"), exact: true })
      .click();
    await page.getByLabel("kg", { exact: true }).fill("60.5");
    await page.getByLabel(l("Reps", "التكرارات"), { exact: true }).fill("6");
    await page
      .getByRole("link", { name: l("Back to Train", "العودة إلى التدريب"), exact: true })
      .click();
    await expect(page.locator("[data-workout-resume]")).toBeVisible();
    await expect(page).toHaveURL(/view=overview/);
    await page.reload();
    await expect(page.locator("[data-workout-resume]")).toBeVisible();
    await page.getByRole("button", { name: l("History", "السجل"), exact: true }).click();
    await page
      .getByRole("button", {
        name: l("Filter by Workout or Date", "تصفية حسب الجلسة أو التاريخ"),
        exact: true,
      })
      .click();
    await expect(
      page.getByLabel(l("Search workout titles", "البحث في عناوين الجلسات")),
    ).toBeVisible();
    await page
      .getByRole("button", { name: l("Apply filters", "تطبيق الفلاتر"), exact: true })
      .click();
    await expect(page).toHaveURL(/view=overview/);
    await page.getByRole("button", { name: l("Workout", "تمرين"), exact: true }).click();
    await page.locator("[data-workout-resume]").getByRole("button").click();
    await expect(page.getByLabel("kg", { exact: true })).toHaveValue("60.5");
    await expect(page.getByLabel(l("Reps", "التكرارات"), { exact: true })).toHaveValue("6");
    expect(backend.tables.workout_sessions).toHaveLength(1);
    await expect(
      page.getByRole("navigation", {
        name: l("Primary navigation", "التنقل الرئيسي"),
        exact: true,
      }),
    ).toHaveCount(0);
  });

  test(`progress comparison views and phone measurements retain state in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    backend.tables.body_measurements = [
      {
        id: crypto.randomUUID(),
        member_id: userId,
        measured_on: "2026-11-12",
        weight_kg: 82,
        waist_cm: null,
        body_fat_pct: 18,
      },
      {
        id: crypto.randomUUID(),
        member_id: userId,
        measured_on: "2026-10-01",
        weight_kg: 84,
        waist_cm: 85,
        body_fat_pct: null,
      },
    ];
    await page.setViewportSize({ width: 390, height: 850 });
    await page.goto("/progress?section=photos");
    await expect(page.locator("[data-photo-side-by-side] figure")).toHaveCount(2);
    const sliderButton = page.getByRole("button", {
      name: l("Slider overlay", "شريط المقارنة"),
      exact: true,
    });
    await sliderButton.focus();
    await page.keyboard.press("Enter");
    const slider = page.getByRole("slider");
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("51");
    await page
      .getByRole("button", { name: l("Side by side", "جنباً إلى جنب"), exact: true })
      .click();
    await expect(page.locator("[data-photo-side-by-side] figure")).toHaveCount(2);
    await sliderButton.click();
    await expect(slider).toHaveValue("51");
    await page.getByRole("button", { name: l("Body", "الجسم"), exact: true }).click();
    const history = page.getByRole("region", {
      name: l("Measurement history", "سجل القياسات"),
      exact: true,
    });
    await expect(history.getByRole("listitem")).toHaveCount(2);
    const latest = history.getByRole("listitem").filter({ hasText: "2026-11-12" });
    await expect(latest.getByRole("definition").nth(1)).toContainText("—");
    await page
      .getByRole("button", { name: l("Add measurements", "إضافة قياسات"), exact: true })
      .click();
    await page.getByLabel(l("Weight kg", "الوزن kg"), { exact: true }).fill("81.5");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: l("Close", "إغلاق"), exact: true })
      .click();
    await page.getByRole("button", { name: l("Photos", "الصور"), exact: true }).click();
    await expect(slider).toHaveValue("51");
    await page.getByRole("button", { name: l("Body", "الجسم"), exact: true }).click();
    await page
      .getByRole("button", { name: l("Add measurements", "إضافة قياسات"), exact: true })
      .click();
    await expect(page.getByLabel(l("Weight kg", "الوزن kg"), { exact: true })).toHaveValue("81.5");
  });

  test(`daily overview layouts retain real status and narrow containment in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    await trainingFeatures(context, { offline: false });
    await page.setViewportSize({ width: 313, height: 850 });
    await page.goto("/today");
    await expect(page.locator("[data-today-rank]")).toContainText(
      locale === "ar" ? "المستوى" : "Level",
    );
    for (const route of ["/today", "/nutrition", "/progress"]) {
      if (route !== "/today") await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }
    const metrics = page.locator("[data-progress-metrics-scope]");
    await expect(metrics).toContainText(locale === "ar" ? "بما فيه المستورد" : "including imports");
    await expect(metrics).toContainText(locale === "ar" ? "القاهرة" : "Cairo time");
  });

  test(`partial nutrition cache never claims a final remaining budget in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale, 14);
    await trainingFeatures(context, { offline: true });
    await page.clock.setFixedTime(new Date("2026-11-12T10:00:00Z"));
    await page.goto("/nutrition");
    const summary = page.locator("[data-stitch-nutrition-summary]");
    await expect(summary).toContainText(locale === "ar" ? "متبقية" : "remaining");
    await expect(summary.locator(".fuel-fill")).toHaveCount(4);
    await context.setOffline(true);
    // Travel forward beyond the seven-day window while keeping cached targets.
    // The public focus/date flow must expose partial records without a false budget.
    await page.clock.setFixedTime(new Date("2026-11-20T10:00:00Z"));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      page.getByLabel(locale === "ar" ? "تاريخ السجل" : "Log date", { exact: true }),
    ).toHaveValue("2026-11-20");
    await page
      .getByRole("button", { name: locale === "ar" ? "إضافة طعام" : "Add food", exact: true })
      .click();
    await page.getByLabel(locale === "ar" ? "السعرات" : "Calories", { exact: true }).fill("500");
    await page.getByRole("dialog").locator('button[type="submit"]').click();
    await expect(summary).toContainText(locale === "ar" ? "من موبايلك بس" : "this phone only");
    await expect(summary).toContainText(
      locale === "ar" ? "عشان تشوف المتبقي" : "Reconnect to see what's left",
    );
    await expect(summary).not.toContainText(/%/);
    expect(backend.tables.food_logs).toHaveLength(0);
    await expect(summary.locator(".fuel-fill")).toHaveCount(0);
    await page.setViewportSize({ width: 313, height: 850 });
    // Shared selection markers remeasure on the next frame after a resize.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
  });

  test(`nutrition loading shows placeholders only until totals arrive in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    await trainingFeatures(context, { offline: false });
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    await context.route("**/rest/v1/food_logs**", async (route) => {
      if (route.request().method() === "GET") await delayed;
      await route.fallback();
    });
    try {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/nutrition", { waitUntil: "domcontentloaded" });
      const text = locale === "ar" ? "جارٍ تحميل إجماليات التغذية…" : "Loading nutrition totals…";
      const loading = page.getByRole("status").filter({ hasText: text });
      await expect(loading).toBeVisible();
      await expect(loading.locator('[aria-hidden="true"]')).toBeVisible();
      await expect(page.locator("[data-stitch-nutrition-summary]")).toHaveCount(0);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      release();
      await expect(loading).toHaveCount(0);
      await expect(page.locator("[data-stitch-nutrition-summary]")).toBeVisible();
    } finally {
      release();
    }
  });

  test(`nutrition loading yields to an error and retry in ${locale}`, async ({ page, context }) => {
    await fakeBackend(context, locale);
    await trainingFeatures(context, { offline: false });
    let fail = true;
    await context.route("**/rest/v1/food_logs**", async (route) => {
      if (fail && route.request().method() === "GET")
        await route.fulfill({ status: 400, json: { message: "Synthetic read failure" } });
      else await route.fallback();
    });
    await page.goto("/nutrition");
    const alert = page
      .getByRole("alert")
      .filter({ hasText: locale === "ar" ? "تعذر التحديث" : "Couldn't refresh" });
    await expect(alert).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByRole("status").filter({
        hasText: locale === "ar" ? "جارٍ تحميل إجماليات التغذية" : "Loading nutrition totals",
      }),
    ).toHaveCount(0);
    fail = false;
    await alert.getByRole("button").click();
    await expect(page.locator("[data-stitch-nutrition-summary]")).toBeVisible();
  });

  test(`Profile disclosures retain password drafts and photo actions in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.goto("/profile");
    const password = page.getByLabel(l("New password", "كلمة المرور الجديدة"), { exact: true });
    const disclosure = page.locator("[data-profile-password] summary");
    await expect(password).not.toBeVisible();
    await disclosure.focus();
    await page.keyboard.press("Enter");
    await password.fill("SyntheticDraftOnly1");
    await disclosure.click();
    await expect(password).not.toBeVisible();
    // A collapsed form still belongs to the unsaved-account navigation guard.
    await page
      .getByRole("navigation", { name: l("Profile sections", "أقسام الملف") })
      .getByRole("button", { name: l("App", "التطبيق"), exact: true })
      .click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page
      .getByRole("button", { name: l("Keep editing", "متابعة التعديل"), exact: true })
      .click();
    await disclosure.focus();
    await page.keyboard.press("Space");
    await expect(password).toHaveValue("SyntheticDraftOnly1");
    await page.locator("[data-profile-activity] summary").click();
    await expect(
      page.getByRole("button", { name: l("Gallery", "المعرض"), exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: l("Take photo", "التقاط صورة"), exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel(l("Take profile photo", "التقاط صورة الملف الشخصي"), { exact: true }),
    ).toHaveAttribute("capture", "user");
    await page
      .getByRole("button", {
        name: l("Review app & offline", "مراجعة التطبيق ودون اتصال"),
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: l("Discard and continue", "تجاهل ومتابعة"), exact: true })
      .click();
    await expect(page).toHaveURL(/section=offline/);
    await page.getByRole("button", { name: l("Account", "الحساب"), exact: true }).click();
    await page.locator("[data-profile-password] summary").click();
    await expect(password).toHaveValue("");
  });

  test(`staff editor Escape restores its originating keyboard action in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    seedPvReviews(backend);
    // Tablet retains the modal sheet; desktop has a separate non-modal pane test.
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/admin/pv");
    const action = page
      .getByRole("region", {
        name: locale === "ar" ? "جدول مراجعة الطلبات" : "Claim review table",
        exact: true,
      })
      .getByRole("button")
      .first();
    await action.focus();
    await page.keyboard.press("Enter");
    const editor = page.getByRole("dialog", {
      name: locale === "ar" ? "مراجعة الطلب" : "Claim review",
      exact: true,
    });
    await expect(editor.getByRole("heading").first()).toBeFocused();
    // Traversal in both directions must remain in the modal, including wrap-around.
    for (const key of ["Tab", "Shift+Tab"])
      for (let index = 0; index < 12; index++) {
        await page.keyboard.press(key);
        await expect
          .poll(() => editor.evaluate((node) => node.contains(document.activeElement)))
          .toBe(true);
      }
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await expect(action).toBeFocused();
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`desktop claim pane preserves queue access and drafts across frames in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    seedPvReviews(backend);
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/admin/pv");
    const table = page.getByRole("region", {
      name: l("Claim review table", "جدول مراجعة الطلبات"),
      exact: true,
    });
    const actions = table.getByRole("button");
    const first = actions.first();
    await first.focus();
    await page.keyboard.press("Enter");
    const editor = page.getByRole("dialog", {
      name: l("Claim review", "مراجعة الطلب"),
      exact: true,
    });
    await expect(editor).toHaveAttribute("aria-modal", "false");
    await expect(editor.getByRole("heading").first()).toBeFocused();
    const queueBox = (await table.boundingBox())!,
      paneBox = (await editor.boundingBox())!;
    expect(
      locale === "ar"
        ? paneBox.x + paneBox.width <= queueBox.x
        : queueBox.x + queueBox.width <= paneBox.x,
    ).toBe(true);
    const reason = editor.getByLabel(l("Decision reason", "سبب القرار"), { exact: true });
    await reason.fill("Retain this synthetic decision across breakpoints and claims.");
    const search = page.getByRole("textbox", {
      name: l("Search claims", "بحث الطلبات"),
      exact: true,
    });
    await search.focus();
    await expect(search).toBeFocused();
    await actions.nth(1).click();
    await expect(reason).toHaveValue("");
    await expect(editor.getByRole("heading").first()).toBeFocused();
    await first.click();
    await expect(reason).toHaveValue(
      "Retain this synthetic decision across breakpoints and claims.",
    );
    // The presentation remounts at the breakpoint; controlled values and retry
    // state belong to PvClaimEditor and must survive both directions.
    await page.setViewportSize({ width: 1024, height: 850 });
    await expect(page.locator("[data-docked-review]")).toHaveCount(0);
    await expect(editor).toBeVisible();
    await expect(reason).toHaveValue(
      "Retain this synthetic decision across breakpoints and claims.",
    );
    await expect(editor.getByRole("heading").first()).toBeFocused();
    for (let index = 0; index < 12; index++) {
      await page.keyboard.press("Tab");
      await expect
        .poll(() => editor.evaluate((node) => node.contains(document.activeElement)))
        .toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(editor).toHaveAttribute("aria-modal", "false");
    await expect(reason).toHaveValue(
      "Retain this synthetic decision across breakpoints and claims.",
    );
    await editor
      .getByRole("button", { name: l("Review decision", "مراجعة القرار"), exact: true })
      .click();
    const confirmation = page.getByRole("dialog", {
      name: l("Review PV decision", "مراجعة قرار PV"),
      exact: true,
    });
    await expect(confirmation).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(confirmation).toHaveCount(0);
    await expect(editor).toBeVisible();
    expect(backend.tables.pv_ledger).toHaveLength(0);
    await reason.focus();
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await expect(first).toBeFocused();
    await first.click();
    await expect(reason).toHaveValue(
      "Retain this synthetic decision across breakpoints and claims.",
    );
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`responsive Pod and claim editors retain keyboard access and drafts in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    seedAdminPods(backend);
    seedPvReviews(backend);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/pods");
    const openRoster = page
      .getByRole("region", {
        name: locale === "ar" ? "جدول المجموعات" : "Pod directory table",
        exact: true,
      })
      .getByRole("button")
      .first();
    await expect(openRoster).toBeVisible();
    if (process.env["PW_UI_SCREENSHOTS"])
      await page.screenshot({
        path: `artifacts/phase6-pod-directory-${locale}.png`,
        animations: "disabled",
      });
    await openRoster.focus();
    await page.keyboard.press("Enter");
    const roster = page.getByRole("dialog", {
      name: locale === "ar" ? "إدارة المجموعة: Test Pod" : "Manage Pod: Test Pod",
      exact: true,
    });
    await expect(roster.getByRole("heading").first()).toBeFocused();
    const sizes = [
      [320, 740],
      [640, 360],
      [768, 1024],
      [1280, 800],
      [1920, 1080],
    ] as const;
    const contained = async (dialog: Locator) => {
      await expect
        .poll(() =>
          dialog.evaluate((node) => {
            const box = node.getBoundingClientRect();
            return (
              box.left >= -1 &&
              box.right <= innerWidth + 1 &&
              box.top >= -1 &&
              box.bottom <= innerHeight + 1 &&
              node.scrollWidth <= node.clientWidth + 1
            );
          }),
        )
        .toBe(true);
    };
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await contained(roster);
    }
    await page.keyboard.press("Escape");
    await expect(roster).toHaveCount(0);
    await page.goto("/admin/pv");
    const table = page.getByRole("region", {
      name: locale === "ar" ? "جدول مراجعة الطلبات" : "Claim review table",
      exact: true,
    });
    const openClaim = table.getByRole("button").first();
    await expect(openClaim).toBeVisible();
    if (process.env["PW_UI_SCREENSHOTS"])
      await page.screenshot({
        path: `artifacts/phase6-claim-queue-${locale}.png`,
        animations: "disabled",
      });
    await openClaim.focus();
    await page.keyboard.press("Enter");
    const review = page.getByRole("dialog", {
      name: locale === "ar" ? "مراجعة الطلب" : "Claim review",
      exact: true,
    });
    await expect(review.getByRole("heading").first()).toBeFocused();
    const reason = review.getByRole("textbox", {
      name: locale === "ar" ? "سبب القرار" : "Decision reason",
      exact: true,
    });
    await reason.fill("Retain this review draft while resizing.");
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await contained(review);
      await expect(reason).toHaveValue("Retain this review draft while resizing.");
      if (process.env["PW_UI_SCREENSHOTS"] && width === 640)
        await review.screenshot({
          path: `artifacts/phase6-claim-landscape-${locale}.png`,
          animations: "disabled",
        });
    }
    await page.keyboard.press("Escape");
    await expect(review).toHaveCount(0);
    await openClaim.click();
    await expect(reason).toHaveValue("Retain this review draft while resizing.");
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`pod leader mobile summaries keep private details closed in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    const pod = crypto.randomUUID();
    backend.tables.user_roles = [{ user_id: userId, role: "pod_leader" }];
    backend.tables.profiles!.push({
      ...backend.tables.profiles![0],
      id: secondExercise,
      display_name: "Pod athlete",
      email: "pod@test.invalid",
    });
    backend.tables.pods = [{ id: pod, leader_id: userId, name: "Test Pod" }];
    backend.tables.pod_members = [{ pod_id: pod, member_id: secondExercise }];
    await page.setViewportSize({ width: 320, height: 850 });
    await page.goto("/members");
    const cards = page.getByRole("list", {
      name: locale === "ar" ? "ملخصات الأعضاء المرتبطين" : "Assigned member summaries",
      exact: true,
    });
    await expect(cards).toContainText("Pod athlete");
    await expect(cards.getByRole("link")).toHaveCount(0);
    await expect(cards).toContainText(locale === "ar" ? "ملخص المجموعة فقط" : "Pod summary only");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: `artifacts/phase6-pod-summary-${locale}.png`,
      animations: "disabled",
    });
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`staff roster separates overview and reviewed editor in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
    backend.tables.profiles!.push({
      ...backend.tables.profiles![0],
      id: secondExercise,
      display_name: "Managed member",
      email: "managed@test.invalid",
    });
    await page.setViewportSize({ width: 1280, height: 850 });
    await page.goto("/admin/members");
    const table = page.getByRole("table", {
      name: locale === "ar" ? "قائمة الأعضاء" : "Member roster",
    });
    await expect(table).toBeVisible();
    await expect(table.getByRole("combobox")).toHaveCount(0);
    const button = table.getByRole("button", { name: /Managed member/ });
    await button.click();
    const editor = page.getByRole("dialog", {
      name: locale === "ar" ? "إدارة العضو" : "Manage member",
      exact: true,
    });
    await expect(editor.getByRole("combobox")).toBeVisible();
    await editor.getByRole("button", { name: locale === "ar" ? /^الوصول:/ : /^Access:/ }).click();
    const review = page.getByRole("dialog", {
      name: locale === "ar" ? "مراجعة تغييرات العضو" : "Review member changes",
      exact: true,
    });
    await expect(review).toBeVisible();
    expect(backend.tables.profiles![1]!.access_active).toBe(true);
    await review
      .getByRole("button", {
        name: locale === "ar" ? "متابعة التعديل" : "Keep editing",
        exact: true,
      })
      .click();
    await expect(editor).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 850 });
    await expect(table).toBeHidden();
    await page
      .getByRole("listitem")
      .filter({ hasText: "Managed member" })
      .getByRole("button")
      .click();
    await expect(editor).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    // Capture the settled drawer, rather than a frame during its entrance transition.
    await expect
      .poll(() => editor.evaluate((node) => Math.abs(node.getBoundingClientRect().left) < 1))
      .toBe(true);
    await page.screenshot({
      path: `artifacts/phase6-member-editor-${locale}.png`,
      animations: "disabled",
    });
  });
}

test("coach sections defer private reads, expand every set and block former coaches", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    member = crypto.randomUUID(),
    session = crypto.randomUUID(),
    now = new Date().toISOString(),
    day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  backend.tables.profiles.push({
    id: member,
    display_name: "Coached member",
    email: "coached@test.invalid",
    access_active: true,
    units: "metric",
    locale: "en",
  });
  backend.tables.workout_sessions = [
    {
      id: session,
      member_id: member,
      title: "Complete leg day",
      started_at: now,
      finished_at: now,
      origin: "native",
    },
  ];
  backend.tables.workout_exercises = Array.from({ length: 8 }, (_, i) => ({
    id: crypto.randomUUID(),
    snapshot: { name_en: `Frozen exercise ${i + 1}`, name_ar: null },
  }));
  backend.tables.set_logs = backend.tables.workout_exercises.map((slot) => ({
    id: crypto.randomUUID(),
    member_id: member,
    session_id: session,
    exercise_id: exerciseId,
    workout_exercise_id: slot.id,
    reps: 8,
    weight_kg: 40,
    created_at: now,
    set_role: "working",
    side: "bilateral",
  }));
  backend.tables.food_logs = [
    { id: crypto.randomUUID(), member_id: member, log_date: day, calories: 750, protein_g: 50 },
  ];
  const privateReads: string[] = [];
  context.on("request", (request) => {
    if (
      request.method() === "GET" &&
      /\/(food_logs|body_measurements|progress_photos)(\?|$)/.test(request.url())
    )
      privateReads.push(request.url());
  });
  await page.goto(`/members/${member}`);
  await expect(
    page.getByRole("navigation", { name: "Member workspace sections", exact: true }),
  ).toBeVisible();
  expect(privateReads).toEqual([]);
  await page.screenshot({ path: "artifacts/phase6-member-overview.png", animations: "disabled" });
  await page.getByRole("button", { name: "Review training history", exact: true }).click();
  await page.getByRole("button", { name: "View sets · Complete leg day", exact: true }).click();
  await expect(page.getByText("Frozen exercise 8", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Nutrition", exact: true }).click();
  await expect(
    page.getByText("Averages use logged days only. Missing days are not zero-intake days.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText("750", { exact: true })).toBeVisible();
  expect(privateReads.some((url) => url.includes("food_logs"))).toBe(true);
  expect(privateReads.some((url) => url.includes("progress_photos"))).toBe(false);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/coach-member-nutrition-mobile.png" });
  backend.tables.user_roles = [{ user_id: userId, role: "coach" }];
  backend.tables.coach_assignments = [];
  privateReads.length = 0;
  await page.reload();
  await expect(
    page.getByText(
      "This workspace is available to the member's current assigned coach and active administrators.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(privateReads).toEqual([]);
});

test("coach roster searches beyond REST caps and reads complete XP and visible workout summaries", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    target = crypto.randomUUID(),
    when = new Date().toISOString(),
    day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  backend.tables.user_roles = [{ user_id: userId, role: "coach" }];
  const members = Array.from({ length: 1005 }, (_, i) => ({
    id: i === 1004 ? target : crypto.randomUUID(),
    display_name: i === 1004 ? "Zed Target" : `Member ${String(i).padStart(4, "0")}`,
    email: `roster-${i}@test.invalid`,
    access_active: true,
    units: "metric",
    locale: "en",
  }));
  backend.tables.profiles.push(...members);
  backend.tables.coach_assignments = members.map((member) => ({
    id: crypto.randomUUID(),
    coach_id: userId,
    member_id: member.id,
    active: true,
  }));
  backend.tables.member_xp_totals = [
    { member_id: userId, xp: 300 },
    { member_id: target, xp: 900000 },
  ];
  backend.tables.workout_sessions = Array.from({ length: 1005 }, () => ({
    id: crypto.randomUUID(),
    member_id: target,
    title: "Complete session",
    started_at: when,
    finished_at: when,
    activity_date: null,
    origin: "native",
  }));
  backend.tables.workout_sessions.push(
    {
      id: crypto.randomUUID(),
      member_id: target,
      title: "Older imported day",
      started_at: when,
      finished_at: when,
      activity_date: "2026-09-01",
      origin: "import",
    },
    {
      id: crypto.randomUUID(),
      member_id: target,
      title: "Unfinished",
      started_at: when,
      finished_at: null,
    },
  );
  const sessionReads: string[] = [];
  context.on("request", (request) => {
    if (request.method() === "GET" && request.url().includes("/rest/v1/workout_sessions"))
      sessionReads.push(request.url());
  });
  await page.goto("/members");
  await expect(
    page.getByText("1005 matching members · names sorted alphabetically", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Search members", { exact: true }).fill("Zed Target");
  await page.getByRole("button", { name: "Apply member search", exact: true }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Zed Target" });
  await expect(row).toContainText("900000 XP");
  await expect(row.getByRole("definition").filter({ hasText: /^1005$/ })).toBeVisible();
  await expect(row).toContainText(day);
  expect(sessionReads.every((url) => new URL(url).searchParams.get("limit") === "1")).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Search members", { exact: true })).toHaveValue("Zed Target");
  await page.getByRole("combobox", { name: "Relationship", exact: true }).selectOption("pod");
  await expect(page.getByText("No members match these filters.", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("listitem").filter({ hasText: "Zed Target" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 850 });
  await expect(page.getByRole("row").filter({ hasText: "Zed Target" })).toContainText("900000 XP");
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/coach-roster-mobile.png" });
});

test("coach policy drafts stay per slot, preserve overrides and refuse stale revisions", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    assignment = crypto.randomUUID(),
    version = crypto.randomUUID(),
    first = crypto.randomUUID(),
    second = crypto.randomUUID();
  await trainingFeatures(context, { progression: true, scheduling: true });
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const item = {
    exercise_id: exerciseId,
    week: 1,
    day: 1,
    target_sets: 3,
    target_reps: "8-12",
    position: 0,
    name_en: "Bench Press",
    name_ar: null,
    muscle: "chest",
    equipment: "barbell",
  };
  const items = [
    { ...item, id: first },
    { ...item, id: second, target_sets: 5, position: 1 },
  ];
  backend.tables.program_assignments = [
    { id: assignment, member_id: userId, program_version_id: version, active: true },
  ];
  backend.tables.program_versions = [
    { id: version, name: "Reviewed program", version: 1, weeks: 1, items },
  ];
  backend.tables.program_schedules = [
    { assignment_id: assignment, member_id: userId, mode: "rotation", start_date: "2026-10-20" },
  ];
  backend.tables.training_policies = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      program_version_id: version,
      slot_key: `${version}:${first}`,
      exercise_id: exerciseId,
      rule: "double",
      working_sets: 3,
      reps_min: 8,
      reps_max: 12,
      duration_target: null,
      increment: 2.5,
      rpe_ceiling: 8,
      upper_limit: null,
      allow_imported: false,
      revision: 1,
      updated_at: "2026-10-20T12:00:00Z",
      override: { reason: "Keep this target", weight_kg: 30, reps: 10, duration_seconds: null },
    },
  ];
  await page.goto(`/members/${userId}?section=training`);
  await expect(page.getByLabel("Schedule mode", { exact: true })).toHaveValue("rotation");
  await expect(page.getByLabel("Program day one", { exact: true })).toHaveValue("2026-10-20");
  await page
    .getByRole("combobox", { name: "Program exercise slot", exact: true })
    .selectOption(first);
  await page.getByLabel("Working sets", { exact: true }).fill("4");
  await page
    .getByRole("combobox", { name: "Program exercise slot", exact: true })
    .selectOption(second);
  await page.getByLabel("Progression rule", { exact: true }).selectOption("double");
  await expect(page.getByLabel("Working sets", { exact: true })).toHaveValue("5");
  await page.getByLabel("RPE ceiling", { exact: true }).fill("7");
  await page
    .getByRole("combobox", { name: "Program exercise slot", exact: true })
    .selectOption(first);
  await expect(page.getByLabel("Working sets", { exact: true })).toHaveValue("4");
  await page.getByRole("button", { name: "Save progression policy", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Test Athlete");
  if (process.env["PW_UI_SCREENSHOTS"]) {
    await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({
      path: "artifacts/coach-policy-review-mobile.png",
      animations: "disabled",
    });
  }
  expect(backend.tables.training_policies[0]!.working_sets).toBe(3);
  await page.getByRole("button", { name: "Confirm coaching changes", exact: true }).click();
  await expect.poll(() => backend.tables.training_policies[0]!.working_sets).toBe(4);
  expect(backend.tables.training_policies[0]!.override).toMatchObject({
    reason: "Keep this target",
    issued_at: "2026-10-20T12:00:00Z",
  });
  await expect(page.getByText(/Progression policy saved/)).toBeVisible();
  await page
    .getByRole("combobox", { name: "Program exercise slot", exact: true })
    .selectOption(second);
  await expect(page.getByLabel("RPE ceiling", { exact: true })).toHaveValue("7");
  await page
    .getByRole("combobox", { name: "Program exercise slot", exact: true })
    .selectOption(first);
  await page.getByLabel("RPE ceiling", { exact: true }).fill("9");
  backend.tables.training_policies[0]!.revision = 3;
  await page.getByRole("button", { name: "Save progression policy", exact: true }).click();
  await page.getByRole("button", { name: "Confirm coaching changes", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("changed");
  await expect(page.getByLabel("RPE ceiling", { exact: true })).toHaveValue("9");
  expect(backend.tables.training_policies[0]!.rpe_ceiling).toBe(8);
  expect(backend.tables.program_versions[0]!.items).toEqual(items);
  await page
    .getByRole("combobox", { name: "Program exercise slot", exact: true })
    .selectOption(second);
  await page.getByLabel("Load increment (kg)", { exact: true }).fill("invalid");
  await page.getByLabel("Progression rule", { exact: true }).selectOption("off");
  await page.getByRole("button", { name: "Save progression policy", exact: true }).click();
  await page.getByRole("button", { name: "Confirm coaching changes", exact: true }).click();
  await expect.poll(() => backend.tables.training_policies.length).toBe(2);
  expect(backend.tables.training_policies[1]).toMatchObject({
    rule: "off",
    working_sets: 5,
    increment: 2.5,
  });
  await page
    .getByRole("combobox", { name: "Program exercise slot", exact: true })
    .selectOption(first);
  await page.getByRole("button", { name: "Reload controls", exact: true }).click();
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(page.getByLabel("RPE ceiling", { exact: true })).toHaveValue("9");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 794 });
  await expect(page.getByLabel("حد الجهد", { exact: true })).toHaveValue("9");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/coach-policy-ar-mobile.png", animations: "disabled" });
});

test("coach reassignment uses one RPC, preserves failures and can reactivate a previous coach", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const memberId = "00000000-0000-4000-8000-000000000091";
  const coachA = "00000000-0000-4000-8000-000000000092";
  const coachB = "00000000-0000-4000-8000-000000000093";
  backend.tables.profiles!.push(
    ...[
      [memberId, "Review Member"],
      [coachA, "Coach A"],
      [coachB, "Coach B"],
    ].map(([id, display_name]) => ({
      ...backend.tables.profiles![0],
      id,
      display_name,
      email: `${id}@test.invalid`,
    })),
  );
  backend.tables.user_roles = [
    { user_id: userId, role: "admin" },
    { user_id: coachA, role: "coach" },
    { user_id: coachB, role: "coach" },
  ];
  backend.tables.coach_assignments = [
    { id: "assignment-a", member_id: memberId, coach_id: coachA, active: true },
  ];
  let release: (() => void) | undefined;
  let failNext = true;
  const calls: Row[] = [];
  await context.route("**/rest/v1/rpc/set_member_coach", async (route) => {
    const args = route.request().postDataJSON() as Row;
    calls.push(args);
    if (failNext) {
      failNext = false;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.fulfill({ status: 503, json: { message: "Assignment unavailable" } });
      return;
    }
    for (const row of backend.tables.coach_assignments!)
      if (row.member_id === args._member) row.active = false;
    if (args._coach) {
      const old = backend.tables.coach_assignments!.find(
        (row) => row.member_id === args._member && row.coach_id === args._coach,
      );
      if (old) old.active = true;
      else
        backend.tables.coach_assignments!.push({
          id: "assignment-b",
          member_id: args._member,
          coach_id: args._coach,
          active: true,
        });
    }
    await route.fulfill({ json: null });
  });
  await page.goto("/admin/members");
  const row = page.getByRole("listitem").filter({ hasText: "Review Member" });
  await row.getByRole("button", { name: /Manage member/ }).click();
  const select = page
    .getByRole("dialog", { name: "Manage member", exact: true })
    .getByRole("combobox");
  await expect(select).toHaveValue(coachA);
  await select.selectOption(coachB);
  const review = page.getByRole("dialog", { name: "Review member changes" });
  await expect(review).toContainText("Review Member");
  await expect(review).toContainText("Coach A");
  await expect(review).toContainText("Coach B");
  expect(calls).toHaveLength(0);
  await review.getByRole("button", { name: "Keep editing" }).click();
  await expect(select).toHaveValue(coachA);
  await select.selectOption(coachB);
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("button", { name: "…", exact: true })).toBeDisabled();
  await expect.poll(() => !!release).toBe(true);
  release!();
  await expect(review.getByRole("alert")).toContainText("Assignment unavailable");
  await expect(review).toContainText("Coach B");
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await expect(select).toHaveValue(coachB);
  await select.selectOption(coachA);
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await expect(select).toHaveValue(coachA);
  await select.selectOption("");
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await expect(select).toHaveValue("");
  expect(calls).toHaveLength(4);
  expect(backend.tables.coach_assignments!.filter((row) => row.active)).toHaveLength(0);
});

test("admin analytics exports the complete roster safely and blocks export after a failed refresh", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const rows = Array.from({ length: 1105 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    display_name: i === 0 ? "=1+1" : `Member ${i + 1}`,
    email: `member-${i}@test.invalid`,
    access_active: true,
    created_at: "2026-01-01T00:00:00Z",
    xp: i === 1104 ? 30003 : i,
    pv: 20,
    w7: 0,
    w30: 0,
  }));
  const snapshot = {
    asOf: "2026-10-26T10:00:00Z",
    period: { from7: "2026-10-20", from30: "2026-09-27", to: "2026-10-26" },
    kpi: {
      members: 1105,
      activeMembers: 1105,
      engaged7: 0,
      workouts7: 0,
      workouts30: 0,
      pvIssued: 22100,
      pendingClaims: 0,
      pendingRedemptions: 0,
    },
    rows,
  };
  let fail = false;
  await context.route("**/rest/v1/rpc/get_admin_analytics", (route) =>
    route.fulfill(
      fail ? { status: 503, json: { message: "Aggregation unavailable" } } : { json: snapshot },
    ),
  );
  await page.goto("/admin/analytics");
  await expect(page.locator("tbody tr")).toHaveCount(50);
  await expect(
    page
      .getByRole("list", { name: "Member summaries", exact: true })
      .getByText("Member 1105", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next members", exact: true }).click();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const csv = readFileSync((await (await file).path())!, "utf8");
  expect(csv).toContain('"text: =1+1"');
  expect(csv).toContain('"Member 1105"');
  expect(csv.trimEnd().split("\r\n")).toHaveLength(1106);
  fail = true;
  await page.getByRole("button", { name: "Refresh analytics", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Complete analytics could not be loaded");
  await expect(page.getByRole("button", { name: "Export CSV", exact: true })).toBeDisabled();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Retry analytics", exact: true }).click();
  await expect(page.getByRole("button", { name: "Export CSV", exact: true })).toBeEnabled();
  await expect(page.locator("tbody tr")).toHaveCount(50);
});

test("analytics filters retain URL state, defer audit and export all members with fresh authority", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const other = crypto.randomUUID();
  const rows = [
    {
      id: userId,
      display_name: "Active member",
      email: "active@test.invalid",
      access_active: true,
      created_at: "2026-10-01T00:00:00Z",
      xp: 500,
      pv: 20,
      w7: 2,
      w30: 5,
    },
    {
      id: other,
      display_name: "Paused member",
      email: "paused@test.invalid",
      access_active: false,
      created_at: "2026-10-01T00:00:00Z",
      xp: 10,
      pv: 2,
      w7: 0,
      w30: 0,
    },
  ];
  const snapshot = {
    asOf: "2026-10-30T10:00:00Z",
    period: { from7: "2026-10-24", from30: "2026-10-01", to: "2026-10-30" },
    kpi: {
      members: 2,
      activeMembers: 1,
      engaged7: 1,
      workouts7: 2,
      workouts30: 5,
      pvIssued: 22,
      pendingClaims: 0,
      pendingRedemptions: 0,
    },
    rows,
  };
  await context.route("**/rest/v1/rpc/get_admin_analytics", (route) =>
    route.fulfill({ json: snapshot }),
  );
  backend.tables.audit_log = [
    {
      id: crypto.randomUUID(),
      actor_id: userId,
      action: "redemption_fulfilled",
      target_type: "redemption",
      created_at: "2026-10-30T10:00:00Z",
    },
  ];
  let auditReads = 0;
  await context.route("**/rest/v1/audit_log**", (route) => {
    auditReads++;
    return route.fallback();
  });
  await page.goto("/admin/analytics");
  await expect(
    page.getByRole("list", { name: "Member summaries", exact: true }).getByRole("listitem"),
  ).toHaveCount(2);
  expect(auditReads).toBe(0);
  await page.getByText("KPI definitions and periods", { exact: true }).click();
  await expect(page.getByText(/PV issued sums positive ledger entries/)).toBeVisible();
  await page.getByRole("textbox", { name: "Search analytics members", exact: true }).fill("Paused");
  await page.getByRole("combobox", { name: "Access filter", exact: true }).selectOption("paused");
  await page.getByRole("combobox", { name: "Member sort", exact: true }).selectOption("workouts");
  // Member-list filters must not rewrite the organization-wide snapshot totals.
  await expect(
    page.getByLabel("Operations metrics", { exact: true }).getByRole("definition").first(),
  ).toHaveText("2");
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Search analytics members", exact: true }),
  ).toHaveValue("Paused");
  await expect(
    page.getByRole("list", { name: "Member summaries", exact: true }).getByRole("listitem"),
  ).toHaveCount(1);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const csv = readFileSync((await (await download).path())!, "utf8");
  expect(csv).toContain("Active member");
  expect(csv).toContain("Paused member");
  await expect(page.getByRole("status").filter({ hasText: "2 members exported" })).toBeVisible();
  await page.getByRole("button", { name: "Show / hide audit trail", exact: true }).click();
  await expect(page.getByText("redemption_fulfilled", { exact: true })).toBeVisible();
  expect(auditReads).toBe(1);
  await page
    .getByRole("textbox", { name: "Search audit events", exact: true })
    .fill("no such event");
  await expect(page.getByRole("status").filter({ hasText: "No audit events match" })).toBeVisible();
  backend.tables.profiles![0]!.access_active = false;
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Active administrator access");
  expect(downloads).toBe(0);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/admin-analytics-ar.png",
      fullPage: true,
      animations: "disabled",
    });
  const exportBounds = await page
    .getByRole("button", { name: "تصدير CSV", exact: true })
    .boundingBox();
  expect(exportBounds).not.toBeNull();
  expect(exportBounds!.x).toBeGreaterThanOrEqual(0);
  expect(exportBounds!.x + exportBounds!.width).toBeLessThanOrEqual(320);
});

test("member management searches beyond the REST cap while paging the displayed roster", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  backend.tables.profiles!.push(
    ...Array.from({ length: 1104 }, (_, i) => ({
      ...backend.tables.profiles![0],
      id: `00000000-0000-4000-8000-${String(i + 2).padStart(12, "0")}`,
      display_name: `Member ${i + 2}`,
      email: `member-${i}@test.invalid`,
    })),
  );
  let reads = 0;
  await context.route("**/rest/v1/profiles**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("id")) return route.fallback();
    const offset = Number(url.searchParams.get("offset") ?? 0);
    reads++;
    await route.fulfill({ json: backend.tables.profiles!.slice(offset, offset + 100) });
  });
  await page.goto("/admin/members");
  await expect(page.getByRole("listitem")).toHaveCount(50);
  // Summary totals describe the full roster, even while the list is paginated.
  const rosterSummary = page.getByRole("definition").filter({ hasText: /^1105$/ });
  await expect(rosterSummary).toHaveCount(3);
  await page.getByRole("textbox").fill("Member 1105");
  await expect(page.getByRole("heading", { name: "Member 1105", exact: true })).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("definition").filter({ hasText: /^1105$/ })).toHaveCount(2);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.screenshot({ path: "artifacts/phase6-roster-en.png", fullPage: true });
  expect(reads).toBeGreaterThan(10);
});

test("body and target inputs reject invalid values and accept Arabic numerals without clamping", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  await page.goto("/progress?section=body");
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await page.getByLabel("Body fat %", { exact: true }).fill("101");
  await page.getByRole("button", { name: "Save measurement", exact: true }).click();
  await expect(page.locator("#body-input-error")).toContainText("at most 100");
  expect(backend.tables.body_measurements ?? []).toHaveLength(0);
  await page.getByLabel("Weight kg", { exact: true }).fill("٨٠٫٥");
  await page.getByLabel("Body fat %", { exact: true }).fill("٢٠");
  await page.getByRole("button", { name: "Save measurement", exact: true }).click();
  await expect.poll(() => backend.tables.body_measurements?.length).toBe(1);
  expect(backend.tables.body_measurements![0]).toMatchObject({ weight_kg: 80.5, body_fat_pct: 20 });
  await page.goto("/admin/targets");
  await page.getByRole("combobox", { name: /^member$/i }).selectOption(userId);
  await expect(page.getByLabel("kcal", { exact: true })).toHaveValue("2200");
  await page.getByLabel("kcal", { exact: true }).fill("-100");
  await page.getByRole("button", { name: "Review targets", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("at least 0");
  expect(backend.tables.nutrition_targets![0]!.calories).toBe(2200);
  await page.getByLabel("kcal", { exact: true }).fill("٢٤٠٠");
  await page.getByRole("button", { name: "Review targets", exact: true }).click();
  expect(backend.tables.nutrition_targets![0]!.calories).toBe(2200);
  await page
    .getByRole("dialog", { name: "Review daily targets" })
    .getByRole("button", { name: "Confirm changes" })
    .click();
  await expect.poll(() => backend.tables.nutrition_targets![0]!.calories).toBe(2400);
});

test("target drafts survive member switching, stale refresh and acknowledgement loss", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const other = "00000000-0000-4000-8000-000000000099";
  backend.tables.profiles!.push({
    ...backend.tables.profiles![0],
    id: other,
    display_name: "Other member",
    email: "other@test.invalid",
  });
  backend.tables.nutrition_targets!.push({
    ...backend.tables.nutrition_targets![0],
    member_id: other,
    calories: 1800,
  });
  let patches = 0,
    lose = true;
  await context.route("**/rest/v1/nutrition_targets**", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    patches++;
    if (lose) {
      lose = false;
      Object.assign(backend.tables.nutrition_targets![0]!, route.request().postDataJSON(), {
        updated_at: "2026-10-30T10:00:00Z",
      });
      await route.abort("connectionfailed");
      return;
    }
    return route.fallback();
  });
  await page.goto("/admin/targets");
  const picker = page.getByRole("combobox", { name: /^member$/i });
  const editor = page.getByRole("region", { name: "Daily targets editor" });
  await expect(
    page.getByRole("status").filter({ hasText: "Select a member to view their saved targets" }),
  ).toBeVisible();
  await picker.selectOption(userId);
  await expect(editor.getByRole("group", { name: "Energy & macros", exact: true })).toBeVisible();
  await expect(editor.getByRole("group", { name: "Hydration", exact: true })).toBeVisible();
  await expect(editor.getByLabel("kcal", { exact: true })).toHaveValue("2200");
  await editor.getByLabel("kcal", { exact: true }).fill("2400");
  await picker.selectOption(other);
  await expect(editor.getByLabel("kcal", { exact: true })).toHaveValue("1800");
  await picker.selectOption(userId);
  await expect(editor.getByLabel("kcal", { exact: true })).toHaveValue("2400");
  // Staff navigation uses Dashboard; exercise the real route-exit draft guard.
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Dashboard", exact: true })
    .click();
  const blocker = page.getByRole("alertdialog", { name: "Unsaved target drafts" });
  await expect(blocker).toBeVisible();
  await blocker.getByRole("button", { name: "Keep editing" }).click();
  await editor.getByRole("button", { name: "Review targets" }).click();
  const review = page.getByRole("dialog", { name: "Review daily targets" });
  await expect(review).toContainText("2200");
  await expect(review).toContainText("2400");
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toBeVisible();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await expect(editor.getByRole("status")).toContainText("Daily targets saved");
  expect(patches).toBe(1);
  await editor.getByLabel("kcal", { exact: true }).fill("2600");
  Object.assign(backend.tables.nutrition_targets![0]!, {
    calories: 2500,
    updated_at: "2026-10-30T11:00:00Z",
  });
  await editor.getByRole("button", { name: "Review targets" }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toContainText("another tab");
  expect(patches).toBe(1);
  await review.getByRole("button", { name: "Keep editing" }).click();
  await expect(editor.getByLabel("kcal", { exact: true })).toHaveValue("2600");
  await editor.getByRole("button", { name: "Reload saved targets" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard and reload" }).click();
  await expect(editor.getByLabel("kcal", { exact: true })).toHaveValue("2500");
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/admin-targets-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(editor.getByLabel("kcal", { exact: true })).toHaveValue("2500");
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/phase6-targets-desktop.png", animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  const arabic = page.getByRole("region", { name: "تعديل الأهداف اليومية" });
  await arabic.getByLabel("kcal", { exact: true }).fill("٢٦٠٠");
  await arabic.getByRole("button", { name: "مراجعة الأهداف", exact: true }).click();
  const arabicReview = page.getByRole("dialog", { name: "مراجعة الأهداف اليومية" });
  await expect(arabicReview).toBeInViewport({ ratio: 0.99 });
  await expect(arabicReview).toContainText("2600");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/admin-targets-ar-mobile.png",
      animations: "disabled",
    });
  expect(patches).toBe(1);
});

test("member role and access review retains denied writes and filters accepted changes", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const member = "00000000-0000-4000-8000-000000000098";
  backend.tables.user_roles = [
    { user_id: userId, role: "admin" },
    { user_id: member, role: "member" },
  ];
  backend.tables.profiles!.push({
    ...backend.tables.profiles![0],
    id: member,
    display_name: "Managed member",
    email: "an-extremely-long-member-address-that-needs-wrapping@test.invalid",
  });
  let block = true,
    writes = 0;
  await context.route("**/rest/v1/profiles**", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    writes++;
    if (block) {
      block = false;
      await route.fulfill({ json: [] });
      return;
    }
    return route.fallback();
  });
  await page.goto("/admin/members");
  const row = page.getByRole("listitem").filter({ hasText: "Managed member" });
  await row.getByRole("button", { name: /Manage member/ }).click();
  const editor = page.getByRole("dialog", { name: "Manage member", exact: true });
  await editor.getByRole("button", { name: /^Access:/ }).click();
  const review = page.getByRole("dialog", { name: "Review member changes" });
  expect(writes).toBe(0);
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toContainText("not confirmed");
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await expect(editor.getByRole("button", { name: /^Access:/ })).toContainText("Paused");
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("combobox", { name: "Access filter" }).selectOption("paused");
  await expect(
    page.getByRole("list", { name: "Member roster", exact: true }).getByRole("listitem"),
  ).toHaveCount(1);
  await row.getByRole("button", { name: /Manage member/ }).click();
  await editor.getByRole("button", { name: "Coach", exact: true }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("combobox", { name: "Role filter" }).selectOption("coach");
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /Manage member/ }).click();
  await editor.getByRole("button", { name: "Coach", exact: true }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Member roster", exact: true }).getByRole("listitem"),
  ).toHaveCount(0);
  expect(writes).toBe(2);
  await page.getByRole("combobox", { name: "Role filter" }).selectOption("all");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  await expect(row).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/admin-members-ar-mobile.png", fullPage: true });
});

test("Pod summaries load complete counts and reviewed roster changes survive failures and retries", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    fixture = seedAdminPods(backend, 1105);
  let profileLists = 0,
    additions = 0,
    removals = 0,
    leaderWrites = 0;
  let failLeader = true,
    loseAdd = true,
    blockRemove = true;
  await context.route("**/rest/v1/profiles**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET" || url.searchParams.has("id")) return route.fallback();
    profileLists++;
    const offset = Number(url.searchParams.get("offset") ?? 0);
    await route.fulfill({ json: backend.tables.profiles!.slice(offset, offset + 100) });
  });
  await context.route("**/rest/v1/pods**", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    leaderWrites++;
    if (failLeader) {
      failLeader = false;
      await route.fulfill({ status: 503, json: { message: "Leader update unavailable" } });
      return;
    }
    return route.fallback();
  });
  await context.route("**/rest/v1/pod_members**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (request.method() === "GET" && !url.searchParams.has("pod_id")) {
      const offset = Number(url.searchParams.get("offset") ?? 0);
      await route.fulfill({ json: backend.tables.pod_members!.slice(offset, offset + 100) });
      return;
    }
    if (request.method() === "POST") {
      additions++;
      if (loseAdd) {
        loseAdd = false;
        backend.tables.pod_members!.push({
          ...request.postDataJSON(),
          created_at: "2026-10-30T11:00:00Z",
        });
        await route.abort("connectionfailed");
        return;
      }
    }
    if (request.method() === "DELETE") {
      removals++;
      if (blockRemove) {
        blockRemove = false;
        await route.fulfill({ json: [] });
        return;
      }
    }
    return route.fallback();
  });
  await page.goto("/admin/pods");
  const summary = page.getByRole("region", { name: "Test Pod", exact: true });
  await expect(summary).toContainText("1005 members");
  await expect(summary).toContainText("Leader A");
  expect(profileLists).toBe(0);
  await expect(summary.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Search Pods" }).fill("Test Pod");
  await summary.getByRole("button", { name: "Manage roster" }).click();
  const roster = page.getByRole("dialog", { name: "Manage Pod: Test Pod", exact: true });
  const leader = roster.getByRole("combobox", { name: /^leader$/i });
  await expect(leader).toBeEnabled();
  await expect(
    roster.getByRole("region", { name: "Pod roster" }).getByRole("listitem"),
  ).toHaveCount(25);
  expect(profileLists).toBeGreaterThan(10);
  await expect.poll(() => new URL(page.url()).searchParams.get("pod")).toBe(fixture.pod);
  await leader.selectOption(fixture.leaderB);
  await roster.getByRole("button", { name: "Review leader change" }).click();
  const reviewLeader = page.getByRole("dialog", { name: "Review Pod leader", exact: true });
  await expect(reviewLeader).toContainText("Leader A");
  await expect(reviewLeader).toContainText("Leader B");
  expect(leaderWrites).toBe(0);
  await reviewLeader.getByRole("button", { name: "Keep editing" }).click();
  await roster.getByRole("button", { name: "Close roster" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("Test Pod");
  await summary.getByRole("button", { name: "Manage roster" }).click();
  await expect(leader).toHaveValue(fixture.leaderB);
  await roster.getByRole("button", { name: "Review leader change" }).click();
  await reviewLeader.getByRole("button", { name: "Confirm changes" }).click();
  await expect(reviewLeader.getByRole("alert")).toContainText("Leader update unavailable");
  await reviewLeader.getByRole("button", { name: "Confirm changes" }).click();
  await expect(reviewLeader).toHaveCount(0);
  await expect(roster.getByText("Pod leader saved.", { exact: true })).toBeVisible();
  expect(leaderWrites).toBe(2);
  await roster
    .getByRole("textbox", { name: "Search Member to add", exact: true })
    .fill("Roster 1105");
  await roster
    .getByRole("combobox", { name: "Member to add", exact: true })
    .selectOption(String(fixture.members[1104]!.id));
  await roster.getByRole("button", { name: "Review member addition" }).click();
  const addition = page.getByRole("dialog", { name: "Review member addition", exact: true });
  await expect(addition).toContainText("Roster 1105");
  expect(additions).toBe(0);
  await addition.getByRole("button", { name: "Confirm changes" }).click();
  await expect(addition.getByRole("alert")).toBeVisible();
  await addition.getByRole("button", { name: "Confirm changes" }).click();
  await expect(addition).toHaveCount(0);
  await expect(roster).toContainText("1006 members in this Pod");
  expect(additions).toBe(1);
  await roster.getByRole("textbox", { name: "Search roster", exact: true }).fill("Roster 1105");
  const added = roster.getByRole("listitem").filter({ hasText: "Roster 1105" });
  await added.getByRole("button", { name: "Remove", exact: true }).click();
  const removal = page.getByRole("dialog", { name: "Review member removal", exact: true });
  await removal.getByRole("button", { name: "Keep editing" }).click();
  expect(removals).toBe(0);
  await added.getByRole("button", { name: "Remove", exact: true }).click();
  await removal.getByRole("button", { name: "Confirm changes" }).click();
  await expect(removal.getByRole("alert")).toContainText("not confirmed");
  await removal.getByRole("button", { name: "Confirm changes" }).click();
  await expect(removal).toHaveCount(0);
  await expect(added).toHaveCount(0);
  await expect(roster).toContainText("1005 members in this Pod");
  expect(removals).toBe(2);
  await roster.getByRole("button", { name: "Close roster" }).click();
  await expect(summary).toContainText("Leader B");
  await expect(summary).toContainText("1005 members");
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/admin-pods-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  await summary.getByRole("button", { name: "إدارة الأعضاء" }).click();
  const arabic = page.getByRole("dialog", { name: "إدارة المجموعة: Test Pod", exact: true });
  await expect(arabic).toBeInViewport({ ratio: 0.99 });
  await expect(
    arabic.getByRole("heading", { name: "إدارة المجموعة: Test Pod", exact: true }),
  ).toBeInViewport({ ratio: 0.99 });
  expect(await arabic.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/admin-pod-roster-ar-mobile.png",
      animations: "disabled",
    });
});

test("Pod creation retains a stable request and stale leader and membership reviews cannot overwrite new state", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    fixture = seedAdminPods(backend);
  backend.tables.pods = [];
  backend.tables.pod_members = [];
  let creates = 0,
    changes = 0,
    removes = 0;
  await context.route("**/rest/v1/pods**", async (route) => {
    if (route.request().method() === "POST") {
      creates++;
      backend.tables.pods!.push({
        ...route.request().postDataJSON(),
        description: null,
        created_at: "2026-10-30T11:00:00Z",
        updated_at: "2026-10-30T11:00:00Z",
      });
      await route.abort("connectionfailed");
      return;
    }
    if (route.request().method() === "PATCH") changes++;
    return route.fallback();
  });
  await context.route("**/rest/v1/pod_members**", async (route) => {
    if (route.request().method() === "DELETE") removes++;
    return route.fallback();
  });
  await page.goto("/admin/pods");
  await expect(page.getByText("No Pods yet. Create your first Pod to get started.")).toBeVisible();
  await page.getByRole("button", { name: "Create pod", exact: true }).click();
  const creator = page.getByRole("dialog", { name: "Create pod", exact: true });
  await creator.getByLabel("Pod name", { exact: true }).fill("New Pod");
  await creator.getByRole("combobox", { name: /^leader$/i }).selectOption(fixture.leaderA);
  await creator.getByRole("button", { name: "Review new Pod" }).click();
  const creation = page.getByRole("dialog", { name: "Review new Pod", exact: true });
  await creation.getByRole("button", { name: "Keep editing" }).click();
  expect(creates).toBe(0);
  await creator.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Create pod", exact: true }).click();
  await expect(creator.getByLabel("Pod name", { exact: true })).toHaveValue("New Pod");
  await creator.getByRole("button", { name: "Review new Pod" }).click();
  await creation.getByRole("button", { name: "Confirm changes" }).click();
  await expect(creation.getByRole("alert")).toBeVisible();
  await creation.getByRole("button", { name: "Keep editing" }).click();
  await expect(creator.getByLabel("Pod name", { exact: true })).toBeDisabled();
  await creator.getByRole("button", { name: "Review new Pod" }).click();
  await creation.getByRole("button", { name: "Confirm changes" }).click();
  const roster = page.getByRole("dialog", { name: "Manage Pod: New Pod", exact: true });
  await expect(roster).toBeVisible();
  expect(creates).toBe(1);
  expect(backend.tables.pods).toHaveLength(1);
  const leader = roster.getByRole("combobox", { name: /^leader$/i });
  await leader.selectOption(fixture.leaderB);
  backend.tables.pods![0]!.leader_id = null;
  backend.tables.pods![0]!.updated_at = "2026-10-30T12:00:00Z";
  await roster.getByRole("button", { name: "Review leader change" }).click();
  const review = page.getByRole("dialog", { name: "Review Pod leader", exact: true });
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toContainText("another tab");
  expect(changes).toBe(0);
  await review.getByRole("button", { name: "Keep editing" }).click();
  await roster.getByRole("button", { name: "Reload saved leader" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard leader draft" }).click();
  await expect(leader).toHaveValue("");
  backend.tables.pod_members!.push({
    pod_id: backend.tables.pods![0]!.id,
    member_id: fixture.members[0]!.id,
    created_at: "2026-10-30T12:00:00Z",
  });
  await roster.getByRole("button", { name: "Refresh roster" }).click();
  const row = roster.getByRole("listitem").filter({ hasText: "Roster 1" });
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  backend.tables.pod_members![0]!.created_at = "2026-10-30T13:00:00Z";
  const removal = page.getByRole("dialog", { name: "Review member removal", exact: true });
  await removal.getByRole("button", { name: "Confirm changes" }).click();
  await expect(removal.getByRole("alert")).toContainText("membership changed");
  expect(removes).toBe(0);
  await removal.getByRole("button", { name: "Keep editing" }).click();
  await leader.selectOption(fixture.leaderB);
  await roster.getByRole("button", { name: "Close roster" }).click();
  // Stay within staff navigation when checking protection for unsaved Pod drafts.
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Dashboard", exact: true })
    .click();
  await expect(page.getByRole("alertdialog", { name: "Unsaved Pod drafts" })).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Keep editing" }).click();
  await page
    .getByRole("region", { name: "New Pod", exact: true })
    .getByRole("button", { name: "Manage roster" })
    .click();
  await expect(leader).toHaveValue(fixture.leaderB);
  backend.tables.user_roles = backend.tables.user_roles!.filter((r) => r.user_id !== userId);
  await roster.getByRole("button", { name: "Review leader change" }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toContainText("administrator access");
  expect(changes).toBe(0);
});

test("Pod loading failures stay visible and refresh failures preserve leader drafts", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    fixture = seedAdminPods(backend);
  let failPods = true,
    failPeople = true;
  await context.route("**/rest/v1/pods**", async (route) => {
    const url = new URL(route.request().url());
    if (failPods && route.request().method() === "GET" && !url.searchParams.has("id")) {
      await route.fulfill({ status: 503, json: { message: "Pod list unavailable" } });
      return;
    }
    return route.fallback();
  });
  await context.route("**/rest/v1/user_roles**", async (route) => {
    const url = new URL(route.request().url());
    if (failPeople && url.searchParams.get("role") === "eq.pod_leader") {
      await route.fulfill({ status: 503, json: { message: "Leader list unavailable" } });
      return;
    }
    return route.fallback();
  });
  await page.goto("/admin/pods");
  await expect(page.getByRole("alert")).toContainText("complete Pod list could not be loaded");
  await expect(page.getByText("No Pods yet. Create your first Pod to get started.")).toHaveCount(0);
  failPods = false;
  await page.getByRole("button", { name: "Retry Pods" }).click();
  await page
    .getByRole("region", { name: "Test Pod", exact: true })
    .getByRole("button", { name: "Manage roster" })
    .click();
  const roster = page.getByRole("dialog", { name: "Manage Pod: Test Pod", exact: true });
  await expect(roster.getByRole("alert")).toContainText(
    "complete member/leader list could not be loaded",
  );
  await expect(roster.getByRole("combobox", { name: /^leader$/i })).toBeDisabled();
  failPeople = false;
  await roster.getByRole("button", { name: "Retry people" }).click();
  await expect(roster.getByRole("combobox", { name: /^leader$/i })).toBeEnabled();
  await page.reload();
  await expect(roster).toBeVisible();
  const leader = roster.getByRole("combobox", { name: /^leader$/i });
  await expect(leader).toHaveValue(fixture.leaderA);
  await leader.selectOption(fixture.leaderB);
  failPods = true;
  await roster.getByRole("button", { name: "Refresh roster" }).click();
  await expect(roster.getByRole("alert")).toContainText("Changes are paused");
  await expect(leader).toHaveValue(fixture.leaderB);
  await expect(roster.getByRole("button", { name: "Review leader change" })).toBeDisabled();
  failPods = false;
  await roster.getByRole("button", { name: "Refresh roster" }).click();
  await expect(roster.getByRole("button", { name: "Review leader change" })).toBeEnabled();
  await expect(leader).toHaveValue(fixture.leaderB);
});

test("invitations search complete history, retain uncertain creation and confirm revocation", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  backend.tables.invites = Array.from({ length: 1005 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(30000 + i).padStart(12, "0")}`,
    email: `invited-${i}@test.invalid`,
    role: "member",
    invited_by: userId,
    created_at: "2026-10-01T10:00:00Z",
    expires_at: i % 4 === 2 ? "2000-01-01T00:00:00Z" : "2030-11-13T10:00:00Z",
    accepted_at: i % 4 === 1 ? "2026-10-03T10:00:00Z" : null,
    revoked_at: i % 4 === 3 ? "2026-10-03T10:00:00Z" : null,
    coach_id: null,
    pod_id: null,
  }));
  let creates = 0,
    revokes = 0,
    blockRevoke = true;
  await context.route("**/rest/v1/invites**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (
      request.method() === "GET" &&
      !url.searchParams.has("id") &&
      !url.searchParams.has("email")
    ) {
      const offset = Number(url.searchParams.get("offset") ?? 0);
      await route.fulfill({ json: backend.tables.invites!.slice(offset, offset + 100) });
      return;
    }
    if (request.method() === "POST") {
      creates++;
      backend.tables.invites!.push({
        ...request.postDataJSON(),
        accepted_at: null,
        revoked_at: null,
        coach_id: null,
        pod_id: null,
        expires_at: "2030-11-13T10:00:00Z",
        created_at: new Date().toISOString(),
      });
      await route.abort("connectionfailed");
      return;
    }
    if (request.method() === "PATCH") {
      revokes++;
      if (blockRevoke) {
        blockRevoke = false;
        await route.fulfill({ json: [] });
        return;
      }
    }
    return route.fallback();
  });
  await page.goto("/admin/invites");
  await expect(page.getByRole("listitem")).toHaveCount(25);
  // Complete-read totals must survive page and search changes.
  const inviteTotals = page
    .getByLabel("Invitation overview", { exact: true })
    .getByRole("definition");
  await expect(inviteTotals.first()).toHaveText("1005");
  await page
    .getByRole("searchbox", { name: "Search invitations" })
    .fill("invited-1004@test.invalid");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("listitem")).toContainText("Pending");
  await expect(inviteTotals.first()).toHaveText("1005");
  await expect(inviteTotals.nth(2)).toHaveText("1");
  await page.getByRole("combobox", { name: "Invitation status" }).selectOption("accepted");
  await expect(page.getByText("No invitations match these filters.")).toBeVisible();
  await page.getByRole("combobox", { name: "Invitation status" }).selectOption("pending");
  await page.getByRole("button", { name: "Create invitation", exact: true }).click();
  const creator = page.getByRole("dialog", { name: "Create invitation", exact: true });
  await creator.getByLabel("Email", { exact: true }).fill(" NEW_MEMBER@Test.Invalid ");
  await creator.getByRole("button", { name: "Review invitation", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review invitation", exact: true });
  await expect(review).toContainText("new_member@test.invalid");
  expect(creates).toBe(0);
  await review.getByRole("button", { name: "Keep editing" }).click();
  await creator.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Create invitation", exact: true }).click();
  await creator.getByRole("button", { name: "Review invitation", exact: true }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toBeVisible();
  await review.getByRole("button", { name: "Keep editing" }).click();
  await expect(creator.getByLabel("Email", { exact: true })).toBeDisabled();
  await creator.getByRole("button", { name: "Review invitation", exact: true }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(creator).toHaveCount(0);
  expect(creates).toBe(1);
  await expect(page.getByRole("status")).toContainText("email delivery is not confirmed");
  await page.getByRole("searchbox", { name: "Search invitations" }).fill("new_member@test.invalid");
  const row = page.getByRole("listitem");
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Revoke", exact: true }).click();
  const revocation = page.getByRole("dialog", {
    name: "Review invitation revocation",
    exact: true,
  });
  await revocation.getByRole("button", { name: "Keep editing" }).click();
  expect(revokes).toBe(0);
  await row.getByRole("button", { name: "Revoke", exact: true }).click();
  await revocation.getByRole("button", { name: "Confirm changes" }).click();
  await expect(revocation.getByRole("alert")).toContainText("not confirmed");
  await revocation.getByRole("button", { name: "Confirm changes" }).click();
  await expect(revocation).toHaveCount(0);
  expect(revokes).toBe(2);
  await page.getByRole("combobox", { name: "Invitation status" }).selectOption("revoked");
  await expect(row).toContainText("Revoked");
  await page.reload();
  await expect(page.getByRole("searchbox", { name: "Search invitations" })).toHaveValue(
    "new_member@test.invalid",
  );
  await expect(row).toContainText("Revoked");
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/admin-invitations-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/admin-invitations-ar-mobile.png", fullPage: true });
});

test("invitation failures and fresh privilege checks retain drafts and block accepted revocation", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "super_admin" }];
  const invitation = {
    id: crypto.randomUUID(),
    email: "waiting@test.invalid",
    role: "member",
    invited_by: userId,
    accepted_at: null as string | null,
    revoked_at: null,
    created_at: "2026-10-01T10:00:00Z",
    expires_at: "2030-11-13T10:00:00Z",
  };
  backend.tables.invites = [invitation];
  let fail = true,
    writes = 0;
  await context.route("**/rest/v1/invites**", async (route) => {
    const url = new URL(route.request().url());
    if (fail && route.request().method() === "GET" && !url.searchParams.has("id")) {
      await route.fulfill({ status: 400, json: { message: "Invitations unavailable" } });
      return;
    }
    if (route.request().method() !== "GET") writes++;
    return route.fallback();
  });
  await page.goto("/admin/invites");
  await expect(page.getByRole("alert")).toContainText("could not be loaded completely");
  await expect(
    page.getByLabel("Invitation overview", { exact: true }).getByRole("definition").first(),
  ).toHaveText("—");
  await expect(page.getByText("No invitations match these filters.")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Retry invitations" }).click();
  // Exercise the desktop action against the same stale-record guard as phone cards.
  await page.setViewportSize({ width: 1280, height: 900 });
  const inviteTable = page.getByRole("table", { name: "Invitations", exact: true });
  await expect(inviteTable.getByRole("row")).toHaveCount(2);
  await inviteTable.getByRole("button", { name: "Revoke", exact: true }).click();
  invitation.accepted_at = new Date().toISOString();
  const revocation = page.getByRole("dialog", {
    name: "Review invitation revocation",
    exact: true,
  });
  await revocation.getByRole("button", { name: "Confirm changes" }).click();
  await expect(revocation.getByRole("alert")).toContainText("was accepted");
  expect(writes).toBe(0);
  await revocation.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("button", { name: "Create invitation", exact: true }).click();
  const creator = page.getByRole("dialog", { name: "Create invitation", exact: true });
  await creator.getByLabel("Email", { exact: true }).fill("privileged@test.invalid");
  await creator.getByRole("combobox", { name: "Role", exact: true }).selectOption("admin");
  await creator.getByRole("button", { name: "Review invitation" }).click();
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const review = page.getByRole("dialog", { name: "Review invitation", exact: true });
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toContainText("super administrator");
  expect(writes).toBe(0);
  await review.getByRole("button", { name: "Keep editing" }).click();
  await expect(creator.getByLabel("Email", { exact: true })).toHaveValue("privileged@test.invalid");
});

test("PV queue searches complete history and approval retries confirm one server award", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    fixture = seedPvReviews(backend, 1005);
  let writes = 0;
  await context.route("**/rest/v1/pv_claims**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET" && !url.searchParams.has("id")) {
      const statuses = url.searchParams.get("status")?.slice(4, -1).split(",") ?? [];
      const offset = Number(url.searchParams.get("offset") ?? 0),
        rows = backend.tables
          .pv_claims!.filter((r) => statuses.includes(String(r.status)))
          .slice(offset, offset + 100);
      await route.fulfill({
        json: rows.map((r) => ({ ...r, pv_tasks: backend.tables.pv_tasks![0] })),
      });
      return;
    }
    if (route.request().method() === "PATCH") {
      writes++;
      const id = url.searchParams.get("id")!.slice(3),
        claim = backend.tables.pv_claims!.find((r) => r.id === id)!;
      Object.assign(claim, route.request().postDataJSON(), {
        reviewed_by: userId,
        reviewed_at: new Date().toISOString(),
      });
      backend.tables.pv_ledger!.push({ claim_id: id, member_id: claim.member_id, points: 50 });
      await route.abort("connectionfailed");
      return;
    }
    return route.fallback();
  });
  await page.goto("/admin/pv");
  await expect(page.getByRole("listitem")).toHaveCount(25);
  // Overview totals cover the complete status read, independently of paging/search.
  const overview = page.getByRole("definition");
  await expect(overview.first()).toHaveText("1006");
  await page.getByRole("textbox", { name: "Search claims" }).fill("PV Member 1005");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(overview.first()).toHaveText("1006");
  await expect(overview.nth(1)).toHaveText("1");
  await page.getByRole("button", { name: "Open claim" }).click();
  const editor = page.getByRole("dialog", { name: "Claim review", exact: true });
  await expect(editor.getByLabel("Decision reason", { exact: true })).toBeEnabled();
  await expect(editor.getByRole("region", { name: "Member evidence" })).toContainText("<script>");
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>)["badEvidence"]),
  ).toBeUndefined();
  await editor.getByLabel("Decision reason", { exact: true }).fill("Evidence checked");
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Open claim" }).click();
  await expect(editor.getByLabel("Decision reason", { exact: true })).toHaveValue(
    "Evidence checked",
  );
  await editor.getByRole("button", { name: "Review decision" }).click();
  const review = page.getByRole("dialog", { name: "Review PV decision", exact: true });
  await expect(review).toContainText("PV Member 1005");
  await expect(review).toContainText("50 PV");
  expect(writes).toBe(0);
  await review.getByRole("button", { name: "Keep editing" }).click();
  await editor.getByRole("button", { name: "Review decision" }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toBeVisible();
  await review.getByRole("button", { name: "Keep editing" }).click();
  await expect(editor.getByLabel("Decision reason", { exact: true })).toBeDisabled();
  await editor.getByRole("button", { name: "Review decision" }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await expect(editor.getByRole("status")).toContainText("Server award receipt: 50 PV");
  expect(writes).toBe(1);
  expect(backend.tables.pv_ledger).toHaveLength(1);
  await expect(editor.getByRole("button", { name: "Review decision" })).toHaveCount(0);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/admin-pv-receipt-mobile.png",
      animations: "disabled",
    });
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("combobox", { name: "Claim status" }).selectOption("reviewed");
  await expect(page.getByRole("listitem")).toContainText("Approved");
  await page.reload();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  expect(backend.tables.pv_claims!.find((r) => r.id === fixture.claims[1004]!.id)!.status).toBe(
    "approved",
  );
});

test("PV reviews require feedback, reject stale edits and preserve self-review and role restrictions", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    fixture = seedPvReviews(backend);
  let writes = 0;
  await context.route("**/rest/v1/pv_claims**", async (route) => {
    if (route.request().method() === "PATCH") writes++;
    return route.fallback();
  });
  await page.goto("/admin/pv");
  await page.getByRole("textbox", { name: "Search claims" }).fill("Test Athlete");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Open claim" }).click();
  const editor = page.getByRole("dialog", { name: "Claim review", exact: true });
  await expect(
    editor.getByText(
      "You cannot review your own claim. Another active administrator must decide it.",
    ),
  ).toBeVisible();
  await expect(editor.getByRole("button", { name: "Review decision" })).toHaveCount(0);
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("textbox", { name: "Search claims" }).fill("PV Member 1");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Open claim" }).click();
  await editor.getByRole("combobox", { name: "Decision", exact: true }).selectOption("needs_info");
  await editor.getByRole("button", { name: "Review decision" }).click();
  await expect(editor.getByRole("alert")).toContainText("Give a reason");
  expect(writes).toBe(0);
  await editor.getByLabel("Decision reason", { exact: true }).fill("Please clarify the evidence");
  backend.tables.pv_claims![0]!.note = "Updated source evidence";
  await editor.getByRole("button", { name: "Review decision" }).click();
  const review = page.getByRole("dialog", { name: "Review PV decision", exact: true });
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toContainText("another tab");
  expect(writes).toBe(0);
  await review.getByRole("button", { name: "Keep editing" }).click();
  await expect(editor.getByLabel("Decision reason", { exact: true })).toHaveValue(
    "Please clarify the evidence",
  );
  await editor.getByRole("button", { name: "Reload saved claim" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Discard and reload claim" })
    .click();
  await expect(editor.getByRole("region", { name: "Member evidence" })).toContainText(
    "Updated source evidence",
  );
  await editor.getByRole("combobox", { name: "Decision", exact: true }).selectOption("needs_info");
  await editor.getByLabel("Decision reason", { exact: true }).fill("Please clarify the evidence");
  await editor.getByRole("button", { name: "Review decision" }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  expect(writes).toBe(1);
  expect(backend.tables.pv_ledger).toHaveLength(0);
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("combobox", { name: "Claim status" }).selectOption("needs_info");
  await page.getByRole("button", { name: "Open claim" }).click();
  await expect(editor).toContainText("Saved review feedback");
  await expect(editor.getByLabel("Decision reason", { exact: true })).toHaveValue("");
  backend.tables.user_roles = [{ user_id: userId, role: "member" }];
  await editor.getByRole("button", { name: "Review decision" }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toContainText("administrator access");
  expect(writes).toBe(1);
  expect(fixture.claims[0]!.status).toBe("needs_info");
});

test("PV task management is separate, validates numbers and reviews visibility", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  seedPvReviews(backend);
  let claimReads = 0,
    inserts = 0;
  await context.route("**/rest/v1/pv_claims**", async (route) => {
    claimReads++;
    return route.fallback();
  });
  await context.route("**/rest/v1/pv_tasks**", async (route) => {
    if (route.request().method() === "POST") inserts++;
    return route.fallback();
  });
  await page.goto("/admin/pv?section=tasks");
  await page.getByRole("button", { name: "Create PV task", exact: true }).click();
  expect(claimReads).toBe(0);
  const creator = page.getByRole("dialog", { name: "Create PV task", exact: true });
  await creator.getByLabel("Title (English)", { exact: true }).fill("New accountability task");
  await creator.getByLabel("PV points", { exact: true }).fill("50x");
  await creator.getByRole("button", { name: "Review new PV task" }).click();
  await expect(creator.getByRole("alert")).toContainText("valid number");
  expect(inserts).toBe(0);
  await creator.getByLabel("PV points", { exact: true }).fill("٥٠");
  await creator.getByRole("button", { name: "Review new PV task" }).click();
  const review = page.getByRole("dialog", { name: "Review new PV task", exact: true });
  await expect(review).toContainText("50 PV");
  expect(inserts).toBe(0);
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  await expect(creator).toHaveCount(0);
  expect(inserts).toBe(1);
  const row = page.getByRole("listitem").filter({ hasText: "New accountability task" });
  await row.getByRole("button", { name: "Edit task", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit PV task", exact: true });
  await expect(editor.getByLabel("PV points", { exact: true })).toHaveValue("50");
  await editor.getByLabel("PV points", { exact: true }).fill("75");
  await editor
    .getByLabel("Description (optional)", { exact: true })
    .fill("Share one accountability check-in.");
  await editor.getByRole("button", { name: "Review task changes" }).click();
  const changes = page.getByRole("dialog", { name: "Review PV task changes", exact: true });
  await expect(changes).toContainText("50 → 75 PV");
  await expect(changes).toContainText("Approved claims keep the points they were awarded.");
  await changes.getByRole("button", { name: "Confirm changes" }).click();
  await expect(editor).toHaveCount(0);
  await expect(row).toContainText("75 PV");
  await expect(row).toContainText("Share one accountability check-in.");
  // Another admin changes the task: the stale edit is refused, then the next edit loads the current row.
  backend.tables.pv_tasks!.find((r) => r.title_en === "New accountability task")!.description =
    "Changed by another admin.";
  await row.getByRole("button", { name: "Edit task", exact: true }).click();
  await editor.getByLabel("PV points", { exact: true }).fill("80");
  await editor.getByRole("button", { name: "Review task changes" }).click();
  await changes.getByRole("button", { name: "Confirm changes" }).click();
  await expect(changes.getByRole("alert")).toContainText("Task details changed");
  await changes.getByRole("button", { name: "Keep editing" }).click();
  await expect(changes).toHaveCount(0);
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(row).toContainText("Changed by another admin.");
  await row.getByRole("button", { name: "Edit task", exact: true }).click();
  await expect(editor.getByRole("textbox", { name: "Description (optional)" })).toHaveValue(
    "Changed by another admin.",
  );
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  expect(inserts).toBe(1);
  await page.getByRole("button", { name: "Create PV task", exact: true }).click();
  await expect(creator.getByLabel("Title (English)", { exact: true })).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(creator).toHaveCount(0);
  await row.getByRole("button", { name: "Hide task", exact: true }).click();
  const visibility = page.getByRole("dialog", { name: "Review task visibility", exact: true });
  await visibility.getByRole("button", { name: "Keep editing" }).click();
  expect(
    backend.tables.pv_tasks!.find((r) => r.title_en === "New accountability task")!.active,
  ).toBe(true);
  await row.getByRole("button", { name: "Hide task", exact: true }).click();
  await visibility.getByRole("button", { name: "Confirm changes" }).click();
  await expect(visibility).toHaveCount(0);
  await expect(row).toContainText("Hidden");
  expect(claimReads).toBe(0);
  await page.getByRole("button", { name: "Review queue", exact: true }).click();
  await expect(page.getByRole("listitem")).toHaveCount(4);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/admin-pv-queue-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/admin-pv-queue-ar-mobile.png", fullPage: true });
});

test("shop queue finds old requests and lost rejection responses never refund twice", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const rewardId = crypto.randomUUID(),
    member = crypto.randomUUID(),
    target = crypto.randomUUID();
  backend.tables.profiles!.push({
    ...backend.tables.profiles![0],
    id: member,
    display_name: "Late queue member",
    email: "late@test.invalid",
  });
  backend.tables.rewards = [
    {
      id: rewardId,
      title_en: "Coach review",
      title_ar: "مراجعة المدرب",
      cost_pv: 75,
      stock: 0,
      active: true,
      created_by: userId,
      description: null,
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
    },
  ];
  backend.tables.redemptions = Array.from({ length: 1005 }, () => ({
    id: crypto.randomUUID(),
    reward_id: rewardId,
    member_id: userId,
    cost_pv: 50,
    status: "pending",
    review_note: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: "2026-10-01T00:00:00Z",
  }));
  backend.tables.redemptions.push({
    id: target,
    reward_id: rewardId,
    member_id: member,
    cost_pv: 50,
    status: "pending",
    review_note: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: "2026-10-01T00:00:00Z",
  });
  let writes = 0,
    lose = true,
    failQueue = false;
  await context.route("**/rest/v1/redemptions**", async (route) => {
    if (route.request().method() === "GET" && failQueue)
      return route.fulfill({ status: 503, json: { message: "Queue unavailable" } });
    if (route.request().method() !== "PATCH") return route.fallback();
    writes++;
    if (lose) {
      lose = false;
      const row = backend.tables.redemptions!.find((r) => r.id === target)!;
      Object.assign(row, route.request().postDataJSON(), {
        reviewed_by: userId,
        reviewed_at: new Date().toISOString(),
      });
      backend.tables.pv_ledger = [
        {
          id: crypto.randomUUID(),
          redemption_id: target,
          source: "refund",
          member_id: member,
          points: 50,
        },
      ];
      backend.tables.rewards![0]!.stock = 1;
      return route.abort("connectionfailed");
    }
    return route.fallback();
  });
  await page.goto("/admin/shop");
  await page.getByRole("textbox", { name: "Search shop", exact: true }).fill("Late queue member");
  // Search narrows the cards, not the complete status-scoped queue total.
  const queueTotal = page
    .getByLabel("Shop overview", { exact: true })
    .getByRole("definition")
    .nth(2);
  await expect(queueTotal).toHaveText("1006");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Late queue member" })
    .getByRole("button", { name: "Review request", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "Fulfillment request", exact: true });
  await editor.getByRole("button", { name: "Review rejection / refund", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("rejection reason");
  await editor.getByRole("textbox", { name: "Review note", exact: true }).fill("Stock unavailable");
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  failQueue = true;
  await page.getByRole("button", { name: "Refresh shop", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Complete shop records could not be loaded");
  await expect(queueTotal).toHaveText("—");
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "Late queue member" })
      .getByRole("button", { name: "Review request", exact: true }),
  ).toBeDisabled();
  failQueue = false;
  await page.getByRole("button", { name: "Refresh shop", exact: true }).click();
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "Late queue member" })
      .getByRole("button", { name: "Review request", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Reward catalogue", exact: true }).click();
  await page.getByRole("button", { name: "Fulfillment queue", exact: true }).click();
  await page
    .getByRole("listitem")
    .filter({ hasText: "Late queue member" })
    .getByRole("button", { name: "Review request", exact: true })
    .click();
  await expect(editor.getByRole("textbox", { name: "Review note", exact: true })).toHaveValue(
    "Stock unavailable",
  );
  await editor.getByRole("button", { name: "Review rejection / refund", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review fulfillment decision", exact: true });
  await expect(review).toContainText("50 PV");
  await expect(review).toContainText("original charged points");
  await review.getByRole("button", { name: "Keep editing" }).click();
  expect(writes).toBe(0);
  await editor.getByRole("button", { name: "Review rejection / refund", exact: true }).click();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toBeVisible();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  expect(writes).toBe(1);
  expect(backend.tables.pv_ledger).toHaveLength(1);
  expect(backend.tables.rewards![0]!.stock).toBe(1);
  await page
    .getByRole("combobox", { name: "Fulfillment status", exact: true })
    .selectOption("rejected");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Fulfillment status", exact: true })).toHaveValue(
    "rejected",
  );
  await page
    .getByRole("listitem")
    .filter({ hasText: "Late queue member" })
    .getByRole("button", { name: "Review request", exact: true })
    .click();
  await expect(editor).toContainText("Stock unavailable");
  await expect(editor.getByRole("button", { name: "Review fulfillment", exact: true })).toHaveCount(
    0,
  );
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/admin-shop-queue-ar.png",
      fullPage: true,
      animations: "disabled",
    });
  // Desktop rows retain the original charged price and open the same reviewed record.
  await page.setViewportSize({ width: 1280, height: 900 });
  const queueTable = page.getByRole("table", { name: "طلبات التسليم", exact: true });
  await expect(queueTable.getByRole("row")).toHaveCount(2);
  await expect(queueTable.getByRole("cell", { name: "50", exact: true })).toBeVisible();
  await queueTable.getByRole("button", { name: "مراجعة الطلب", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "طلب التسليم", exact: true })).toContainText(
    "Stock unavailable",
  );
});

test("shop catalogue creation validates stock, retains uncertain requests and guards visibility", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  let inserts = 0,
    lose = true,
    orders = 0;
  await context.route("**/rest/v1/redemptions**", (route) => {
    orders++;
    return route.fallback();
  });
  await context.route("**/rest/v1/rewards**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    inserts++;
    if (lose) {
      lose = false;
      const data = route.request().postDataJSON();
      backend.tables.rewards = [
        {
          ...data,
          active: true,
          description: null,
          stock: 0,
          created_at: "2026-10-01T00:00:00Z",
          updated_at: "2026-10-01T00:00:00Z",
        },
      ];
      return route.abort("connectionfailed");
    }
    return route.fallback();
  });
  await page.goto("/admin/shop?section=catalogue");
  await page.getByRole("button", { name: "Create reward", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Create reward", exact: true });
  await editor.getByLabel("English reward title", { exact: true }).fill("New reward");
  await editor.getByLabel("PV cost", { exact: true }).fill("50x");
  await editor.getByRole("button", { name: "Review new reward", exact: true }).click();
  await expect(editor.getByRole("alert")).toBeVisible();
  expect(inserts).toBe(0);
  await editor.getByLabel("PV cost", { exact: true }).fill("٥٠");
  await editor.getByLabel("Stock (blank = unlimited)", { exact: true }).fill("٠");
  await editor.getByRole("button", { name: "Review new reward", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review new reward", exact: true });
  await expect(review).toContainText("Stock: 0");
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toBeVisible();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  expect(inserts).toBe(1);
  expect(orders).toBe(0);
  await page.getByRole("button", { name: "Hide reward", exact: true }).click();
  const visibility = page.getByRole("dialog", { name: "Review reward visibility", exact: true });
  backend.tables.rewards![0]!.updated_at = "2026-10-02T00:00:00Z";
  await visibility.getByRole("button", { name: "Confirm changes" }).click();
  await expect(visibility.getByRole("alert")).toContainText("Reward changed");
  expect(backend.tables.rewards![0]!.active).toBe(true);
  await visibility.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("button", { name: "Refresh shop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Hide reward", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Hide reward", exact: true }).click();
  await visibility.getByRole("button", { name: "Confirm changes" }).click();
  await expect(visibility).toHaveCount(0);
  expect(backend.tables.rewards![0]!.active).toBe(false);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/admin-shop-catalogue.png",
      fullPage: true,
      animations: "disabled",
    });
  await page.setViewportSize({ width: 1280, height: 900 });
  const catalogueTable = page.getByRole("table", { name: "Reward catalogue", exact: true });
  await expect(catalogueTable.getByRole("row")).toHaveCount(2);
  await catalogueTable.getByRole("button", { name: "Show reward", exact: true }).click();
  await expect(visibility).toContainText("Show for new requests");
  await visibility.getByRole("button", { name: "Keep editing" }).click();
  expect(backend.tables.rewards![0]!.active).toBe(false);
  await page.getByRole("heading", { name: "Reward shop", exact: true }).click();
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/phase6-shop-desktop.png", animations: "disabled" });
});

test("program sessions retain row drafts and review copy, publication and assignment retries", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    fixture = seedProgramEditor(backend),
    calls = await mockProgramEditor(context, backend, true);
  let releaseSessions!: () => void;
  const libraryFirst = new Promise<void>((resolve) => {
    releaseSessions = resolve;
  });
  await context.route("**/rest/v1/program_items**", async (route) => {
    if (route.request().method() === "GET") await libraryFirst;
    await route.fallback();
  });
  const catalogueRead = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith("/rest/v1/exercises") &&
      Number(new URL(response.url()).searchParams.get("offset")) > 0,
  );
  await page.goto(`/admin/programs?program=${fixture.program}`);
  const builder = page.getByRole("region", { name: "Program builder", exact: true });
  await catalogueRead;
  await expect(builder).toBeVisible();
  // An incomplete session read is unavailable, not an empty session with zero sets.
  const sessionCount = builder
    .getByText("Session exercises", { exact: true })
    .locator("..")
    .getByRole("definition");
  await expect(sessionCount).toHaveText("—");
  await expect(builder.getByText("Loading exercise library…", { exact: true })).toHaveCount(0);
  releaseSessions();
  await expect(builder.getByText("Bench Press", { exact: true })).toBeVisible();
  await expect(sessionCount).toHaveText("1");
  await builder.getByRole("button", { name: "Edit exercise row", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit session exercise", exact: true });
  await editor.getByLabel("Working sets", { exact: true }).fill("٤");
  await editor.getByLabel("Reps / time target", { exact: true }).fill("10-15");
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await builder.getByRole("combobox", { name: "Week", exact: true }).selectOption("2");
  await builder.getByRole("combobox", { name: "Day", exact: true }).selectOption("2");
  await expect(builder.getByText("Barbell Row", { exact: true })).toBeVisible();
  await expect(builder.getByText("Bench Press", { exact: true })).toHaveCount(0);
  await builder.getByRole("button", { name: /Resume row draft/ }).click();
  await expect(editor.getByLabel("Working sets", { exact: true })).toHaveValue("٤");
  await editor.getByRole("button", { name: "Review session exercise", exact: true }).click();
  const rowReview = page.getByRole("dialog", { name: "Review session exercise", exact: true });
  expect(backend.tables.program_items![0]!.target_sets).toBe(3);
  await rowReview.getByRole("button", { name: "Confirm changes" }).click();
  await expect(editor).toHaveCount(0);
  await expect(
    builder.getByRole("button", { name: "Review publication", exact: true }),
  ).toBeEnabled();
  await builder.getByRole("button", { name: "Review week-one copy", exact: true }).click();
  const copy = page.getByRole("dialog", { name: "Review week-one copy", exact: true });
  await expect(copy).toContainText("replaces all saved rows");
  await copy.getByRole("button", { name: "Keep editing" }).click();
  expect(calls.copy).toBe(0);
  await builder.getByRole("button", { name: "Review week-one copy", exact: true }).click();
  await copy.getByRole("button", { name: "Confirm changes" }).click();
  await expect(copy.getByRole("alert")).toContainText("Copy unavailable");
  await copy.getByRole("button", { name: "Confirm changes" }).click();
  await expect(copy).toHaveCount(0);
  expect(calls.copy).toBe(2);
  expect(backend.tables.program_items!.filter((r) => r.week === 2)).toMatchObject([
    { exercise_id: exerciseId, day: 1, target_sets: 4 },
  ]);
  await builder.getByRole("button", { name: "Review publication", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Review program publication", exact: true });
  await publish.getByRole("button", { name: "Confirm changes" }).click();
  await expect(publish.getByRole("alert")).toBeVisible();
  await publish.getByRole("button", { name: "Confirm changes" }).click();
  await expect(publish).toHaveCount(0);
  expect(backend.tables.program_versions).toHaveLength(1);
  expect(calls.publish).toBe(2);
  await builder
    .getByRole("combobox", { name: "Member to assign", exact: true })
    .selectOption(fixture.member);
  await builder.getByRole("button", { name: "Review assignment", exact: true }).click();
  const assign = page.getByRole("dialog", { name: "Review program assignment", exact: true });
  await expect(assign).toContainText("Program member");
  await expect(assign).toContainText("No active program");
  await assign.getByRole("button", { name: "Confirm changes" }).click();
  await expect(assign.getByRole("alert")).toBeVisible();
  await assign.getByRole("button", { name: "Confirm changes" }).click();
  await expect(assign).toHaveCount(0);
  expect(backend.tables.program_assignments).toHaveLength(1);
  expect(calls.assignment).toBe(2);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/program-assignments-mobile.png", fullPage: true });
  await builder.getByRole("button", { name: "Session builder", exact: true }).click();
  await builder.getByRole("combobox", { name: "Week", exact: true }).selectOption("2");
  await builder.getByRole("combobox", { name: "Day", exact: true }).selectOption("1");
  await expect(builder.getByText("Bench Press", { exact: true })).toBeVisible();
  await page.reload();
  await expect(builder.getByRole("combobox", { name: "Week", exact: true })).toHaveValue("2");
  await expect(builder.getByRole("combobox", { name: "Day", exact: true })).toHaveValue("1");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/program-builder-ar-mobile.png", fullPage: true });
});

test("coach sets rest days per week on the program draft", async ({ page, context }) => {
  const backend = await fakeBackend(context),
    fixture = seedProgramEditor(backend);
  await mockProgramEditor(context, backend);
  await page.goto(`/admin/programs?program=${fixture.program}`);
  const builder = page.getByRole("region", { name: "Program builder", exact: true });
  const rest = builder.getByLabel("Rest days per week");
  await expect(rest).toHaveValue("");
  await expect(rest).toHaveAccessibleDescription(/rotation schedules/);
  const saved = page.waitForRequest(
    (r) => r.method() === "PATCH" && new URL(r.url()).pathname.endsWith("/rest/v1/programs"),
  );
  await rest.selectOption("2");
  expect((await saved).postDataJSON()).toEqual({ rest_days_per_week: 2 });
  await expect(rest).toHaveValue("2");
  await expect(rest).toBeEnabled();
  expect(backend.tables.programs![0]!.rest_days_per_week).toBe(2);
});

test("program review rejects changed previews and new program inputs never clamp invalid weeks", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    fixture = seedProgramEditor(backend);
  await mockProgramEditor(context, backend);
  await page.goto(`/admin/programs?program=${fixture.program}`);
  const builder = page.getByRole("region", { name: "Program builder", exact: true });
  await builder.getByRole("button", { name: "Review week-one copy", exact: true }).click();
  backend.tables.program_items![1]!.target_sets = 9;
  const copy = page.getByRole("dialog", { name: "Review week-one copy", exact: true });
  await copy.getByRole("button", { name: "Confirm changes" }).click();
  await expect(copy.getByRole("alert")).toContainText("preview changed");
  expect(backend.tables.program_items![1]!.target_sets).toBe(9);
  await copy.getByRole("button", { name: "Keep editing" }).click();
  await builder.getByRole("button", { name: "Edit exercise row", exact: true }).click();
  const rowEditor = page.getByRole("dialog", { name: "Edit session exercise", exact: true });
  await rowEditor.getByLabel("Working sets", { exact: true }).fill("5");
  backend.tables.program_items![0]!.target_reps = "12-15";
  await rowEditor.getByRole("button", { name: "Review session exercise", exact: true }).click();
  const staleRow = page.getByRole("dialog", { name: "Review session exercise", exact: true });
  await staleRow.getByRole("button", { name: "Confirm changes" }).click();
  await expect(staleRow.getByRole("alert")).toBeVisible();
  await staleRow.getByRole("button", { name: "Keep editing" }).click();
  await rowEditor.getByRole("button", { name: "Discard row draft", exact: true }).click();
  await page.getByRole("button", { name: "Discard row changes", exact: true }).click();
  await expect(rowEditor.getByLabel("Reps / time target", { exact: true })).toHaveValue("12-15");
  await expect(rowEditor.getByLabel("Working sets", { exact: true })).toHaveValue("3");
  await rowEditor.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Create program", exact: true }).click();
  const creator = page.getByRole("dialog", { name: "Create program", exact: true });
  await creator.getByLabel("Program name", { exact: true }).fill("New program");
  await creator.getByLabel("Weeks", { exact: true }).fill("53");
  await creator.getByRole("button", { name: "Review new program", exact: true }).click();
  await expect(creator.getByRole("alert")).toContainText("at most 52");
  expect(backend.tables.programs).toHaveLength(1);
  await creator.getByLabel("Weeks", { exact: true }).fill("٢");
  await creator.getByRole("button", { name: "Review new program", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Review new program", exact: true })
    .getByRole("button", { name: "Confirm changes" })
    .click();
  await expect(page.getByRole("dialog", { name: "Review new program", exact: true })).toHaveCount(
    0,
  );
  await expect(creator).toHaveCount(0);
  expect(backend.tables.programs).toHaveLength(2);
  await expect(page.getByRole("region", { name: "Program builder", exact: true })).toContainText(
    "New program",
  );
});

test("structured exercise edits keep per-exercise drafts, media boundaries and approved alternatives", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  backend.tables.exercises![0]!.guidance = {
    steps_en: "Original English",
    steps_ar: "الشرح الأصلي",
    editor_note: "Preserve source metadata",
  };
  backend.tables.exercises![0]!.media = {
    url: "https://owned.test.invalid/demo.gif",
    author: "Original coach",
    source: "Coach recording",
    license: "original",
    permission: "Recorded permission",
    attribution: "Original coach",
    poster: "",
  };
  let saves = 0,
    lose = true;
  await context.route("**/rest/v1/exercises**", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    saves++;
    if (lose) {
      lose = false;
      const id = new URL(route.request().url()).searchParams.get("id")!.slice(3),
        row = backend.tables.exercises!.find((e) => e.id === id)!;
      Object.assign(row, route.request().postDataJSON(), { updated_at: new Date().toISOString() });
      return route.abort("connectionfailed");
    }
    return route.fallback();
  });
  await page.goto("/admin/exercises");
  const press = page.getByRole("listitem").filter({ hasText: "Bench Press" }),
    row = page.getByRole("listitem").filter({ hasText: "Barbell Row" });
  await press.getByRole("button", { name: "Edit exercise", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit exercise", exact: true });
  await editor.getByRole("button", { name: "Guidance", exact: true }).click();
  await editor
    .getByLabel("English steps, one per line", { exact: true })
    .fill("Draft English press");
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await row.getByRole("button", { name: "Edit exercise", exact: true }).click();
  await editor.getByRole("button", { name: "Guidance", exact: true }).click();
  await expect(editor.getByLabel("English steps, one per line", { exact: true })).toHaveValue("");
  await editor.getByRole("button", { name: "Media rights", exact: true }).click();
  await expect(editor.getByLabel("HTTPS media URL", { exact: true })).toHaveValue("");
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await press.getByRole("button", { name: "Edit exercise", exact: true }).click();
  await expect(editor.getByLabel("English steps, one per line", { exact: true })).toHaveValue(
    "Draft English press",
  );
  await editor.getByRole("button", { name: "Classification", exact: true }).click();
  await editor.getByLabel("Equipment tags, comma separated", { exact: true }).fill("barbell");
  await editor.getByLabel("Movement classification", { exact: true }).fill("horizontal_push");
  await editor.getByLabel("Reviewed bilingual guidance and rights", { exact: true }).check();
  await editor.getByRole("button", { name: "Review exercise changes", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review exercise changes", exact: true });
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review.getByRole("alert")).toBeVisible();
  await review.getByRole("button", { name: "Confirm changes" }).click();
  await expect(review).toHaveCount(0);
  expect(saves).toBe(1);
  expect(backend.tables.exercises![0]!.guidance).toMatchObject({
    steps_en: "Draft English press",
    editor_note: "Preserve source metadata",
  });
  expect(backend.tables.exercises![0]!.editorial_status).toBe("reviewed");
  await editor.getByRole("button", { name: "Alternatives", exact: true }).click();
  await editor
    .getByRole("combobox", { name: "Alternative exercise", exact: true })
    .selectOption(secondExercise);
  await editor
    .getByLabel("Equipment explanation in English", { exact: true })
    .fill("Use the available barbell setup");
  await editor.getByLabel("Arabic explanation", { exact: true }).fill("استخدم البار المتاح");
  await editor.getByRole("button", { name: "Review alternative", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Review alternative", exact: true })
    .getByRole("button", { name: "Confirm changes" })
    .click();
  await expect.poll(() => backend.tables.exercise_alternatives?.length).toBe(1);
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await press.getByRole("button", { name: "Archive", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Review exercise visibility", exact: true })
    .getByRole("button", { name: "Confirm changes" })
    .click();
  await expect(press).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Exercise visibility", exact: true })
    .selectOption("archived");
  await expect(press).toHaveCount(1);
  expect(backend.tables.exercises![0]!.guidance).toMatchObject({ steps_en: "Draft English press" });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 794 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/exercise-catalogue-ar-mobile.png", fullPage: true });
});

test("catalogue search reaches beyond the REST cap and coverage failures never become zero", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const base = backend.tables.exercises![0]!;
  backend.tables.exercises = Array.from({ length: 1006 }, (_, i) => ({
    ...base,
    id: crypto.randomUUID(),
    name_en: `Exercise ${String(i).padStart(4, "0")}`,
  }));
  const tail = backend.tables.exercises.at(-1)!;
  tail.name_en = "Curated tail exercise";
  tail.active = false;
  const version = crypto.randomUUID();
  backend.tables.program_versions = [{ id: version, items: [{ exercise_id: tail.id }] }];
  backend.tables.program_assignments = Array.from({ length: 200 }, () => ({
    id: crypto.randomUUID(),
    program_version_id: version,
    active: true,
  }));
  let failed = false,
    reads = 0;
  await context.route("**/rest/v1/program_versions**", async (route) => {
    if (route.request().method() === "GET") {
      reads++;
      if (failed) return route.fulfill({ status: 503, json: { message: "Coverage unavailable" } });
    }
    return route.fallback();
  });
  await page.goto("/admin/exercises");
  await expect(
    page.getByText("Active-program exercise coverage: 1 · Editorial exceptions: 1", {
      exact: true,
    }),
  ).toBeVisible();
  expect(reads).toBe(2);
  await page
    .getByRole("combobox", { name: "Editorial filter", exact: true })
    .selectOption("required");
  await expect(
    page.getByRole("combobox", { name: "Exercise visibility", exact: true }),
  ).toHaveValue("all");
  await page.getByRole("textbox", { name: "Search exercises", exact: true }).fill("Curated tail");
  await expect(page.getByText("Curated tail exercise", { exact: true })).toBeVisible();
  failed = true;
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Coverage is unavailable; it is not zero.");
  await expect(
    page
      .getByRole("combobox", { name: "Editorial filter", exact: true })
      .locator('option[value="required"]'),
  ).toHaveAttribute("disabled", "");
  failed = false;
  await page.getByRole("button", { name: "Retry coverage", exact: true }).click();
  await expect(
    page.getByText("Active-program exercise coverage: 1 · Editorial exceptions: 1", {
      exact: true,
    }),
  ).toBeVisible();
});

test("coach workout history uses frozen exercise names after catalogue renaming", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const session = crypto.randomUUID(),
    slot = crypto.randomUUID();
  backend.tables.exercises![0]!.name_en = "Renamed catalogue exercise";
  backend.tables.workout_sessions = [
    {
      id: session,
      member_id: userId,
      title: "Historical workout",
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      origin: "native",
    },
  ];
  backend.tables.workout_exercises = [
    { id: slot, snapshot: { name_en: "Original Bench Press", name_ar: "البنش الأصلي" } },
  ];
  backend.tables.set_logs = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      session_id: session,
      exercise_id: exerciseId,
      workout_exercise_id: slot,
      reps: 8,
      weight_kg: 40,
      set_role: "working",
      side: "bilateral",
    },
  ];
  await page.goto(`/members/${userId}?section=training`);
  await page.getByRole("button", { name: "View sets · Historical workout", exact: true }).click();
  await expect(page.getByText(/Original Bench Press/)).toBeVisible();
});
test("MIT guidance keeps provenance and branded media stays in internal preview", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { guidance: true });
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  let mediaRequests = 0;
  await context.route(
    "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/**",
    (route) => {
      mediaRequests++;
      const gif = route.request().url().endsWith(".gif"),
        file = `artifacts/exercise-preview-source/${gif ? "gif" : "image"}`;
      const body = existsSync(file)
        ? readFileSync(file)
        : Buffer.from(
            gif
              ? "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
              : "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/e0AAAAASUVORK5CYII=",
            "base64",
          );
      return route.fulfill({ body, contentType: gif ? "image/gif" : "image/jpeg" });
    },
  );
  await page.goto("/admin/exercises");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Bench Press" })
    .getByRole("button", { name: "Edit exercise", exact: true })
    .click();
  await page.getByRole("button", { name: "Guidance", exact: true }).click();
  await page.getByText("Use MIT exercise text library", { exact: true }).click();
  await page.getByLabel("Search reference exercises", { exact: true }).fill("barbell bench press");
  await page
    .getByRole("button", { name: "Preview reference: barbell bench press", exact: true })
    .click();
  expect(mediaRequests).toBe(0);
  await page.getByRole("button", { name: "Preview Prime Vanguard styling", exact: true }).click();
  const preview = page.getByRole("region", { name: "Prime Vanguard media preview", exact: true });
  const illustration = preview.getByRole("img", { name: /barbell bench press/ });
  await expect(illustration).toBeVisible();
  await expect
    .poll(() => illustration.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  expect(mediaRequests).toBe(1);
  await page.getByRole("button", { name: "Play GIF", exact: true }).click();
  await expect(illustration).toHaveAttribute("src", /\.gif$/);
  await expect.poll(() => mediaRequests).toBe(2);
  await page.getByRole("button", { name: "Stop demonstration", exact: true }).click();
  await expect(illustration).toHaveAttribute("src", /\.(jpg|jpeg|png)$/);
  await preview.screenshot({ path: "artifacts/exercise-brand-preview.png" });
  await page.getByRole("button", { name: "Use draft English guidance", exact: true }).click();
  await expect(page.getByLabel("English steps, one per line", { exact: true })).not.toHaveValue("");
  await expect(
    page.getByLabel("Reviewed bilingual guidance and rights", { exact: true }),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "Review exercise changes", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Review exercise changes", exact: true })
    .getByRole("button", { name: "Confirm changes" })
    .click();
  await expect
    .poll(() => backend.tables.exercises!.find((e) => e.id === exerciseId)?.guidance)
    .toMatchObject({
      text_source: { repository: "hasaneyldrm/exercises-dataset", license: "MIT" },
    });
  expect(backend.tables.exercises!.find((e) => e.id === exerciseId)?.media).toBeNull();
});

test("coach configures progression and rotation without rewriting a frozen plan", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { progression: true, scheduling: true });
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const assignment = "00000000-0000-4000-8000-000000000080",
    version = "00000000-0000-4000-8000-000000000081",
    slot = "00000000-0000-4000-8000-000000000082",
    occurrence = "00000000-0000-4000-8000-000000000083";
  const item = {
    id: slot,
    exercise_id: exerciseId,
    week: 1,
    day: 1,
    target_sets: 3,
    target_reps: "8-12",
    position: 0,
    name_en: "Bench Press",
    name_ar: null,
    muscle: "chest",
    equipment: "barbell",
  };
  backend.tables.program_assignments = [
    { id: assignment, member_id: userId, program_version_id: version, active: true },
  ];
  backend.tables.program_versions = [
    { id: version, name: "Coached plan", version: 1, weeks: 1, items: [item] },
  ];
  await context.route("**/rest/v1/rpc/configure_program_schedule", async (route) => {
    const r = route.request().postDataJSON();
    backend.tables.program_schedules = [
      { assignment_id: assignment, member_id: userId, mode: r._mode, start_date: r._start },
    ];
    backend.tables.session_occurrences = [
      {
        id: occurrence,
        assignment_id: assignment,
        member_id: userId,
        program_version_id: version,
        week: 1,
        day: 1,
        ordinal: 1,
        due_date: null,
        status: "scheduled",
      },
    ];
    await route.fulfill({ json: null });
  });
  await context.route("**/rest/v1/rpc/start_session_occurrence", async (route) => {
    const r = route.request().postDataJSON();
    let session = backend.tables.workout_sessions!.find((s) => s.occurrence_id === occurrence);
    if (!session) {
      session = {
        id: r._session,
        member_id: userId,
        started_at: r._started,
        finished_at: null,
        occurrence_id: occurrence,
        origin: "native",
      };
      backend.tables.workout_sessions!.push(session);
      backend.tables.session_occurrences![0]!.status = "in_progress";
    }
    await route.fulfill({ json: session });
  });
  await page.goto(`/members/${userId}?section=training`);
  await page.getByLabel("Schedule mode", { exact: true }).selectOption("rotation");
  await page.getByRole("button", { name: "Save schedule", exact: true }).click();
  await page.getByRole("button", { name: "Confirm coaching changes", exact: true }).click();
  await expect.poll(() => backend.tables.program_schedules?.[0]?.mode).toBe("rotation");
  await page
    .getByRole("combobox", { name: "Program exercise slot", exact: true })
    .selectOption(slot);
  await page.getByLabel("Progression rule", { exact: true }).selectOption("double");
  await page.getByRole("button", { name: "Save progression policy", exact: true }).click();
  await page.getByRole("button", { name: "Confirm coaching changes", exact: true }).click();
  await expect.poll(() => backend.tables.training_policies?.length).toBe(1);
  expect(backend.tables.training_policies![0]).toMatchObject({
    rule: "double",
    slot_key: `${version}:${slot}`,
  });
  expect(backend.tables.program_versions![0]!.items).toEqual([item]);
  await page.goto("/train");
  await expect(
    page.getByRole("navigation", { name: "Training sections", exact: true }).getByRole("button"),
  ).toHaveCount(3);
  await expect(page.locator("[data-scheduled-preview] [data-exercise-hero]")).toBeVisible();
  await expect(page.locator("[data-scheduled-preview]")).toContainText(item.name_en);
  await expect(page.locator("[data-scheduled-preview] [data-session-exercises] > li")).toHaveCount(
    1,
  );
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toHaveCount(1);
  const agenda = page.getByRole("button", { name: "View agenda", exact: true });
  await agenda.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Hide agenda", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(page.getByRole("button", { name: "Move W1 D1", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Hide agenda", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start session", exact: true })).toHaveCount(1);
  await page.screenshot({ path: "artifacts/stitch-scheduled-preview.png", fullPage: true });
  await page.getByRole("button", { name: "Start session", exact: true }).click();
  await expect.poll(() => backend.tables.workout_sessions!.length).toBe(1);
  expect(backend.tables.workout_sessions![0]!.occurrence_id).toBe(occurrence);
});
