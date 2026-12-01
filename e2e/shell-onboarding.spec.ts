import { test, expect, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { userId, user, fakeBackend } from "./support/fake-backend";
import {
  expectAlignedControls,
  openCardioHistory,
  seedAdminPods,
  seedPvReviews,
  trainingFeatures,
} from "./support/helpers";

for (const locale of ["en", "ar"] as const) {
  test(`responsive member and staff route matrix contains content in ${locale}`, async ({
    page,
    context,
  }, testInfo) => {
    testInfo.setTimeout(180000);
    const backend = await fakeBackend(context, locale);
    seedAdminPods(backend);
    seedPvReviews(backend);
    await trainingFeatures(context, { guidance: true, cardio: true, social: true, offline: true });
    await context.route("**/rest/v1/rpc/get_cardio_history", (route) =>
      route.fulfill({ json: [] }),
    );
    backend.tables.pods![0]!.name = "Prime Vanguard " + "Squad".repeat(25);
    backend.tables.pv_tasks![0]!.title_en = "Training assessment " + "Evidence".repeat(22);
    backend.tables.pv_tasks![0]!.title_ar = "مراجعة التدريب " + "متابعة".repeat(22);
    const analyticsRows = backend.tables.profiles!.map((row) => ({
      ...row,
      xp: 100,
      pv: 25,
      w7: 2,
      w30: 4,
    }));
    await context.route("**/rest/v1/rpc/get_admin_analytics", (route) =>
      route.fulfill({
        json: {
          asOf: "2026-11-11T10:00:00Z",
          period: { from7: "2026-11-05", from30: "2026-10-13", to: "2026-11-11" },
          kpi: {
            members: analyticsRows.length,
            activeMembers: analyticsRows.length,
            engaged7: analyticsRows.length,
            workouts7: analyticsRows.length * 2,
            workouts30: analyticsRows.length * 4,
            pvIssued: 200,
            pendingClaims: 3,
            pendingRedemptions: 0,
          },
          rows: analyticsRows,
        },
      }),
    );
    const routes = [
      "/today",
      "/train",
      "/train?section=program",
      "/train?section=history",
      "/train?section=cardio",
      "/nutrition",
      "/progress",
      "/progress?section=strength",
      "/progress?section=body",
      "/progress?section=photos",
      "/rewards",
      "/rewards?section=shop",
      "/rewards?section=journey",
      "/rewards?section=community",
      "/profile",
      "/profile?section=preferences",
      "/profile?section=offline",
      "/profile?section=privacy",
      "/members",
      "/admin/members",
      "/admin/programs",
      "/admin/exercises",
      "/admin/pods",
      "/admin/pv",
      "/admin/pv?section=tasks",
      "/admin/shop",
      "/admin/shop?section=catalogue",
      "/admin/invites",
      "/admin/targets",
      "/admin/analytics",
    ];
    const sizes = [
      [320, 740],
      [390, 844],
      [640, 480],
      [768, 1024],
      [820, 1180],
      [1024, 768],
      [1280, 800],
      [1920, 1080],
    ] as const;
    const evidence: { route: string; width: number; height: number; documentWidth: number }[] = [];
    for (const route of routes) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(
        page.locator('[role="status"]:visible').filter({ hasText: /^(Loading|جارٍ تحميل)/ }),
      ).toHaveCount(0);
      // Ensure long-content fixtures arrived before measuring their smallest layout.
      if (route === "/admin/pods")
        await expect(
          page.getByRole("cell", { name: String(backend.tables.pods![0]!.name), exact: true }),
        ).toBeVisible();
      if (route === "/admin/pv")
        await expect(
          page
            .getByRole("cell", {
              name: String(backend.tables.pv_tasks![0]![locale === "ar" ? "title_ar" : "title_en"]),
              exact: true,
            })
            .first(),
        ).toBeVisible();
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
            message: `${locale} ${route} at ${width}x${height}`,
          })
          .toBeLessThanOrEqual(width + 1);
        evidence.push({
          route,
          width,
          height,
          documentWidth: await page.evaluate(() => document.documentElement.scrollWidth),
        });
        if (
          process.env["PW_UI_SCREENSHOTS"] &&
          width === 1280 &&
          ["/admin/pods", "/admin/pv", "/nutrition"].includes(route)
        )
          await page.screenshot({
            path: `artifacts/phase6-responsive-${route.split("/").filter(Boolean).join("-")}-${locale}.png`,
            animations: "disabled",
          });
      }
    }
    // Store only viewport/route evidence, never member records or screenshots of real accounts.
    const engine = testInfo.project.name === "mobile-chromium" ? "" : `-${testInfo.project.name}`;
    writeFileSync(
      `artifacts/phase6-responsive-${locale}${engine}.json`,
      JSON.stringify(evidence, null, 2),
    );
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`Phase 5 profile and fallback stay readable in ${locale}`, async ({ page, context }) => {
    await fakeBackend(context, locale);
    await page.goto("/profile");
    await expect(
      page.getByRole("region", { name: locale === "ar" ? "بيانات الحساب" : "Account credentials" }),
    ).toBeVisible();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
    await page.setViewportSize({ width: 390, height: 850 });
    await page.screenshot({ path: `artifacts/phase5-profile-${locale}.png`, fullPage: true });
    await page
      .getByRole("button", {
        name: locale === "ar" ? /^اللغة والوحدات والراحة/ : /^Language, units & rest/,
      })
      .click();
    await expect(page).toHaveURL(/section=preferences/);
    await page.goto("/this-page-does-not-exist");
    await expect(
      page.getByRole("heading", {
        name: locale === "ar" ? "الصفحة غير موجودة" : "Page not found",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: locale === "ar" ? "الصفحة الرئيسية" : "Go home",
        exact: true,
      }),
    ).toBeVisible();
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`member controls align across narrow mobile and desktop in ${locale}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120000);
    await fakeBackend(context, locale);
    await trainingFeatures(context, { cardio: true, social: true, imports: true });
    await context.route("**/rest/v1/rpc/get_cardio_history", (r) => r.fulfill({ json: [] }));
    await context.route("**/rest/v1/rpc/social_action", (r) =>
      r.fulfill({
        json: {
          account: {
            member_id: userId,
            code: "PF-1234567890ABCDEF",
            discoverable: false,
            sharing: false,
          },
          friends: [],
          blocked: [],
          challenges: [],
        },
      }),
    );
    for (const width of [320, 393, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      await page.goto("/train");
      await page
        .getByRole("button", { name: locale === "ar" ? "الكارديو" : "Cardio", exact: true })
        .click();
      await page
        .getByText(locale === "ar" ? "الكارديو وHIIT" : "Cardio & HIIT", { exact: true })
        .click();
      const filter = page.getByRole("combobox", {
        name: locale === "ar" ? "تصفية نشاط السجل" : "History activity filter",
        exact: true,
      });
      await openCardioHistory(page);
      await expect(filter).toBeVisible();
      await expectAlignedControls(page);
      if (width === 320) {
        await filter.focus();
        await page.keyboard.press("End");
        await page.keyboard.press("Enter");
        await expect(filter).toHaveValue("hiit");
        await page.keyboard.press("Escape");
        await filter
          .locator("..")
          .screenshot({ path: `artifacts/alignment-history-filter-${locale}.png` });
        await page.screenshot({
          path: `artifacts/alignment-train-${locale}-320.png`,
          fullPage: true,
        });
      }
      for (const route of [
        "/progress?section=strength",
        "/profile?section=preferences",
        "/profile?section=privacy",
        "/rewards?section=community",
        "/nutrition?entry=quick",
      ]) {
        await page.goto(route);
        await expect(page.locator("main")).toBeVisible();
        await expect(page.locator("select").first()).toBeVisible();
        await expectAlignedControls(page);
      }
    }
  });
  test(`admin filter controls align across narrow mobile and desktop in ${locale}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120000);
    const backend = await fakeBackend(context, locale);
    backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
    for (const width of [320, 393, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      for (const route of [
        "/admin/members",
        "/admin/exercises",
        "/admin/invites",
        "/admin/pv",
        "/members",
      ]) {
        await page.goto(route);
        await expect(page.locator("select").first()).toBeVisible();
        await expectAlignedControls(page);
      }
      if (width === 320)
        await page.screenshot({
          path: `artifacts/alignment-admin-${locale}-320.png`,
          fullPage: true,
        });
    }
  });
}

test("member sections restore URLs and profile navigation protects unsaved preferences and passwords", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await page.goto("/progress");
  await expect(page.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByLabel("Weight kg", { exact: true })).toHaveCount(0);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/progress-overview-mobile.png" });
  await page.getByRole("button", { name: "Body", exact: true }).click();
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await expect(page.getByLabel("Weight kg", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Body", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await page.getByLabel("Weight kg", { exact: true }).fill("79");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Photos", exact: true }).click();
  await page.getByRole("button", { name: "Slider overlay", exact: true }).click();
  await expect(page.getByLabel("Drag to reveal · Before / After")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await expect(page.getByLabel("Weight kg", { exact: true })).toHaveValue("79");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.goto("/rewards?section=shop");
  await expect(page.getByRole("button", { name: "Community", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Level 91 Locked", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Community", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Leaderboard & activity by Pod" })).toBeVisible();
  await page.goBack();
  await expect.poll(() => new URL(page.url()).searchParams.get("section")).toBe("shop");
  await page.goto("/profile?section=preferences");
  await expect(page.getByLabel("Display name", { exact: true })).toBeVisible();
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/profile-preferences-mobile.png" });
  // The loaded profile replaces the field once; typing before that would be overwritten.
  await expect(page.getByLabel("Display name", { exact: true })).not.toHaveValue("");
  await page.getByLabel("Display name", { exact: true }).fill("Unsaved name");
  await page.getByRole("button", { name: "Data", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Unsaved changes");
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("Unsaved name");
  await page.getByRole("button", { name: "Data", exact: true }).click();
  await page.getByRole("button", { name: "Discard and continue", exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("section")).toBe("privacy");
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  await page.getByLabel("Display name", { exact: true }).fill("Saved name");
  let rejectProfileSave = true;
  await context.route("**/rest/v1/profiles?**", async (route) => {
    if (route.request().method() === "PATCH" && rejectProfileSave) {
      rejectProfileSave = false;
      await route.fulfill({ json: [] });
    } else await route.fallback();
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Could not save preferences");
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("Saved name");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.locator("[data-profile-password] summary").click();
  await page.getByLabel("New password", { exact: true }).fill("TemporaryPassword1");
  await page.getByRole("button", { name: "Show password", exact: true }).first().click();
  await expect(page.getByLabel("New password", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "App", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
});

test("profile sign-out clears other tabs and a new identity cannot render cached admin data", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const b = "00000000-0000-4000-8000-000000000096";
  backend.tables.profiles!.push(
    { ...backend.tables.profiles![0], id: b, display_name: "Member B", email: "b@test.invalid" },
    {
      ...backend.tables.profiles![0],
      id: "00000000-0000-4000-8000-000000000097",
      display_name: "Sensitive Victim",
      email: "private@test.invalid",
    },
  );
  backend.tables.user_roles = [
    { user_id: userId, role: "admin" },
    { user_id: b, role: "member" },
  ];
  await page.goto("/admin/members");
  // Select the visible mobile heading, not text duplicated in the desktop table and action labels.
  await expect(page.getByRole("heading", { name: "Sensitive Victim", exact: true })).toBeVisible();
  const original = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(
      (key) => key.startsWith("sb-") && key.endsWith("-auth-token"),
    )!;
    return JSON.parse(localStorage.getItem(key)!);
  });
  const other = await context.newPage();
  await other.goto("/profile");
  await other.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(other).toHaveURL(/\/auth/);
  await page.bringToFront();
  await expect(page).toHaveURL(/\/auth/);
  await expect.poll(() => new URL(page.url()).searchParams.get("redirect")).toBe("/admin/members");
  await expect(page.getByText("Sensitive Victim", { exact: true })).toHaveCount(0);
  const userB = { ...user, id: b, email: "b@test.invalid" };
  const tokenBody = Buffer.from(
    JSON.stringify({
      sub: b,
      role: "authenticated",
      aud: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 86400,
    }),
  ).toString("base64url");
  await context.route("**/auth/v1/**", async (route) => {
    const action = new URL(route.request().url()).pathname.split("/").pop();
    if (action === "token")
      await route.fulfill({
        json: { ...original, user: userB, access_token: `eyJhbGciOiJIUzI1NiJ9.${tokenBody}.test` },
      });
    else await route.fulfill({ json: userB });
  });
  let release!: () => void;
  let requested = false;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route("**/rest/v1/user_roles**", async (route) => {
    if (new URL(route.request().url()).searchParams.get("user_id") === `eq.${b}`) {
      requested = true;
      await hold;
    }
    await route.fallback();
  });
  await page.evaluate(() => {
    const state = { leaked: false };
    (window as unknown as { reviewPrivacy: { leaked: boolean } }).reviewPrivacy = state;
    new MutationObserver(() => {
      if (document.body.textContent?.includes("Sensitive Victim")) state.leaked = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.getByLabel("Email", { exact: true }).fill("b@test.invalid");
  await page.getByLabel("Password", { exact: true }).fill("Member-password-123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect.poll(() => requested).toBe(true);
  await expect(page.getByText("Checking permissions…", { exact: true })).toBeVisible();
  await expect(page.getByText("Sensitive Victim", { exact: true })).toHaveCount(0);
  release();
  await expect(
    page.getByText("You don't have access to this area.", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { reviewPrivacy: { leaked: boolean } }).reviewPrivacy.leaked,
    ),
  ).toBe(false);
  await other.close();
});

for (const locale of ["en", "ar"] as const) {
  test(`onboarding setup remains responsive through review in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    Object.assign(backend.tables.profiles[0], { onboarding_completed: false, display_name: "" });
    const ar = locale === "ar";
    await page.setViewportSize({ width: 393, height: 1067 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/onboarding");
    await expect(page.locator("[data-onboarding-welcome]")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    if (process.env["PW_ONBOARDING_CAPTURE"])
      await page.screenshot({
        path: `artifacts/onboarding-${process.env["PW_ONBOARDING_CAPTURE"]}-${locale}-welcome.png`,
        fullPage: true,
      });
    await page
      .getByRole("button", { name: ar ? "بدء الإعداد" : "Begin setup", exact: true })
      .click();
    await page
      .getByLabel(ar ? "الاسم الظاهر" : "Display name", { exact: true })
      .fill("Test Athlete");
    await page.getByRole("button", { name: ar ? "رجوع" : "Back", exact: true }).click();
    await expect(page.locator("[data-onboarding-welcome]")).toBeVisible();
    await page
      .getByRole("button", { name: ar ? "بدء الإعداد" : "Begin setup", exact: true })
      .click();
    await expect(
      page.getByLabel(ar ? "الاسم الظاهر" : "Display name", { exact: true }),
    ).toHaveValue("Test Athlete");
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 1067 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }
    await page.setViewportSize({ width: 393, height: 1067 });
    if (process.env["PW_ONBOARDING_CAPTURE"])
      await page.screenshot({
        path: `artifacts/onboarding-${process.env["PW_ONBOARDING_CAPTURE"]}-${locale}-profile.png`,
        fullPage: true,
      });
    await page.getByRole("button", { name: ar ? "متابعة" : "Continue", exact: true }).click();
    const preferences = page.locator("[data-onboarding-training-preferences]");
    await expect(preferences).toBeVisible();
    const imperial = preferences.locator('input[value="imperial"]');
    await imperial.check();
    await expect(preferences.locator('[aria-live="polite"]')).toContainText("132.28 lb");
    const effort = preferences.locator("summary");
    await effort.focus();
    await page.keyboard.press("Enter");
    await expect(preferences.locator("details")).toHaveAttribute("open", "");
    for (const width of [320, 393, 768, 1280]) {
      await page.setViewportSize({ width, height: 1067 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }
    await page.setViewportSize({ width: 393, height: 1067 });
    // ResizeObserver updates the decorative marker on the next animation frame.
    // Wait for its real bounds before using a full-page image as visual evidence.
    await expect
      .poll(async () =>
        preferences.locator("[data-section-slider]").evaluate((marker) => {
          const selected = marker.parentElement?.querySelector("label:has(input:checked)");
          return (
            !!selected &&
            Math.abs(
              marker.getBoundingClientRect().width - selected.getBoundingClientRect().width,
            ) < 1
          );
        }),
      )
      .toBe(true);
    if (process.env["PW_ONBOARDING_CAPTURE"])
      await page.screenshot({
        path: `artifacts/onboarding-training-${locale}.png`,
        fullPage: true,
      });
    await page.getByRole("button", { name: ar ? "رجوع" : "Back", exact: true }).click();
    await page.getByRole("button", { name: ar ? "متابعة" : "Continue", exact: true }).click();
    await expect(preferences.locator('input[value="imperial"]')).toBeChecked();
    await page.getByRole("button", { name: ar ? "متابعة" : "Continue", exact: true }).click();
    const heading = page.getByRole("heading", {
      name: ar ? "المراجعة والموافقة" : "Review & consent",
    });
    await expect(heading).toBeFocused();
    await expect(
      page.getByRole("button", {
        name: ar ? "ادخل Prime Fitness" : "Enter Prime Fitness",
        exact: true,
      }),
    ).toBeDisabled();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    if (process.env["PW_ONBOARDING_CAPTURE"])
      await page.screenshot({
        path: `artifacts/onboarding-${process.env["PW_ONBOARDING_CAPTURE"]}-${locale}-consent.png`,
        fullPage: true,
      });
    await page
      .getByRole("checkbox", { name: ar ? "أفهم وأوافق" : "I understand and agree" })
      .check();
    await expect(
      page.getByRole("button", {
        name: ar ? "ادخل Prime Fitness" : "Enter Prime Fitness",
        exact: true,
      }),
    ).toBeEnabled();
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`optional onboarding device setup handles install outcomes in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    const ar = locale === "ar";
    await page.setViewportSize({ width: 393, height: 850 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/onboarding");
    await expect(
      page.getByRole("heading", { name: ar ? "اكتمل إعداد حسابك" : "Your setup is complete" }),
    ).toBeFocused();
    if (process.env["PW_ONBOARDING_CAPTURE"])
      await page.screenshot({ path: `artifacts/onboarding-ready-${locale}.png`, fullPage: true });
    await page
      .getByRole("button", { name: ar ? "التطبيق والإشعارات" : "App & notifications", exact: true })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(
      page.getByText(
        ar
          ? "تنبيهات الدفع والتذكيرات المجدولة قادمة لاحقاً."
          : "Push alerts and scheduled reminders are coming later.",
        { exact: true },
      ),
    ).toBeVisible();
    const installation = page.getByRole("region", {
      name: ar ? "تثبيت التطبيق" : "App installation",
      exact: true,
    });
    await expect(installation.getByRole("button")).toHaveCount(0);
    for (const width of [320, 393, 768, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }
    await page.setViewportSize({ width: 393, height: 850 });
    if (process.env["PW_ONBOARDING_CAPTURE"])
      await page.screenshot({ path: `artifacts/onboarding-device-${locale}.png`, fullPage: true });
    for (const outcome of ["dismissed", "failed", "accepted"]) {
      await page.evaluate((outcome) => {
        const event = new Event("beforeinstallprompt", { cancelable: true });
        Object.assign(event, {
          prompt: async () => {
            if (outcome === "failed") throw new Error("Synthetic prompt failure");
          },
          userChoice: Promise.resolve({ outcome }),
        });
        window.dispatchEvent(event);
      }, outcome);
      await installation
        .getByRole("button", {
          name: ar ? "تثبيت برايم فيتنس" : "Install Prime Fitness",
          exact: true,
        })
        .click();
      if (outcome === "failed") await expect(installation.getByRole("alert")).toBeVisible();
      else
        await expect(installation.getByRole("status")).toContainText(
          outcome === "accepted"
            ? ar
              ? "تم طلب التثبيت"
              : "Installation requested"
            : ar
              ? "تم تخطي التثبيت"
              : "Installation skipped",
        );
      await expect(
        installation.getByText(ar ? "يعمل كتطبيق مثبت" : "Running as an installed app", {
          exact: true,
        }),
      ).toHaveCount(0);
    }
    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    await expect(installation.getByRole("status")).toContainText(
      ar ? "يعمل كتطبيق مثبت" : "Running as an installed app",
    );
    await page
      .getByRole("button", {
        name: ar ? "العودة إلى شاشة الاستعداد" : "Return to ready screen",
        exact: true,
      })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(
      page.getByRole("link", { name: ar ? "الانتقال إلى اليوم" : "Go to Today", exact: true }),
    ).toBeVisible();
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`full onboarding persists coaching context and reaches the app in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    Object.assign(backend.tables.profiles[0], { onboarding_completed: false, display_name: "" });
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/onboarding");
    await page.getByRole("button", { name: l("Begin setup", "بدء الإعداد"), exact: true }).click();
    await page
      .getByLabel(l("Display name", "الاسم الظاهر"), { exact: true })
      .fill("Synthetic Athlete");
    await page.getByRole("button", { name: l("Continue", "متابعة"), exact: true }).click();
    await page.getByRole("checkbox", { name: l("Strength", "القوة"), exact: true }).check();
    await page
      .getByRole("radio", { name: l("Novice (0–1 year)", "مبتدئ (0–1 سنة)"), exact: true })
      .check();
    await page
      .getByLabel(l("Available training days per week", "أيام التدريب المتاحة أسبوعياً"))
      .selectOption("3");
    await page.getByRole("checkbox", { name: l("Dumbbells", "دمبل"), exact: true }).check();
    await page.getByRole("button", { name: l("Continue", "متابعة"), exact: true }).click();
    await expect(
      page.getByRole("region", {
        name: l("Saved training preferences", "تفضيلات التدريب المحفوظة"),
      }),
    ).toContainText(l("Strength", "القوة"));
    await page.getByRole("checkbox", { name: l("I understand and agree", "أفهم وأوافق") }).check();
    await page
      .getByRole("button", { name: l("Enter Prime Fitness", "ادخل Prime Fitness"), exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: l("Your setup is complete", "اكتمل إعداد حسابك") }),
    ).toBeVisible();
    expect(backend.tables.profiles[0].training_preferences).toEqual({
      goals: ["strength"],
      experience: "novice",
      weekly_days: 3,
      equipment: ["dumbbells"],
    });
    expect(backend.tables.profiles[0].onboarding_completed).toBe(true);
    if (process.env["PW_UI_SCREENSHOTS"])
      await page.screenshot({
        path: `artifacts/onboarding-full-ready-${locale}.png`,
        fullPage: true,
      });
    await page.reload();
    await expect(
      page.getByRole("region", {
        name: l("Saved training preferences", "تفضيلات التدريب المحفوظة"),
      }),
    ).toContainText(l("Dumbbells", "دمبل"));
    await page
      .getByRole("button", { name: l("Prime Vanguard apps", "تطبيقات برايم فانجارد"), exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: l("Your Prime Vanguard apps", "تطبيقات برايم فانجارد") }),
    ).toBeFocused();
    await page
      .getByRole("button", {
        name: l("Continue to device setup", "متابعة إلى إعداد الجهاز"),
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: l("Return to ready screen", "العودة إلى شاشة الاستعداد"),
        exact: true,
      })
      .click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page
      .getByRole("link", { name: l("Go to Today", "الانتقال إلى اليوم"), exact: true })
      .click();
    await expect(page).toHaveURL(/\/today/);
  });
}

test("onboarding retains choices, reviews consent and recovers a lost save receipt", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  Object.assign(backend.tables.profiles[0], { onboarding_completed: false, display_name: "" });
  let writes = 0;
  await context.route("**/rest/v1/profiles**", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    writes++;
    Object.assign(backend.tables.profiles[0], route.request().postDataJSON());
    return route.abort("failed");
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Begin setup", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByLabel("Display name", { exact: true })).toBeFocused();
  await page.getByLabel("Display name", { exact: true }).fill("New Athlete");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("radio", { name: /Imperial/ }).check();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("New Athlete");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("radio", { name: /Imperial/ })).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review & consent" })).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Enter Prime Fitness", exact: true }),
  ).toBeDisabled();
  await page.getByRole("checkbox", { name: "I understand and agree" }).check();
  await page.getByRole("button", { name: "Enter Prime Fitness", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(writes).toBe(1);
  await expect(page.getByRole("button", { name: "Back", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Enter Prime Fitness", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your setup is complete" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your setup is complete" })).toBeFocused();
  await expect(page.getByText(/No active program is assigned yet/)).toBeVisible();
  expect(writes).toBe(1);
  expect(backend.tables.profiles[0].units).toBe("imperial");
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "test-results/onboarding-complete-mobile.png", fullPage: true });
});

test("onboarding does not overwrite completed setup or misreport an unavailable program", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  let writes = 0,
    fail = true;
  await context.route("**/rest/v1/profiles**", (route) => {
    if (route.request().method() === "PATCH") writes++;
    return route.fallback();
  });
  await context.route("**/rest/v1/program_assignments**", (route) =>
    fail ? route.fulfill({ status: 503, json: { message: "Unavailable" } }) : route.fallback(),
  );
  await page.goto("/onboarding");
  await expect(page.getByRole("heading", { name: "Your setup is complete" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("setup remains saved");
  fail = false;
  await page.getByRole("button", { name: "Retry program check" }).click();
  await expect(page.getByText(/No active program is assigned yet/)).toBeVisible();
  expect(writes).toBe(0);
});

test("onboarding language radios keep keyboard focus and assigned members get a program action", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  let blockProfileRefresh = false;
  await context.route("**/rest/v1/profiles**", (route) => {
    if (route.request().method() === "PATCH") blockProfileRefresh = true;
    if (route.request().method() === "GET" && blockProfileRefresh)
      return route.fulfill({ status: 403, json: { message: "Unavailable" } });
    return route.fallback();
  });
  backend.tables.profiles[0].onboarding_completed = false;
  backend.tables.program_assignments = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      program_version_id: crypto.randomUUID(),
      active: true,
    },
  ];
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/onboarding");
  await page.getByRole("radio", { name: "English", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('input[name="welcome-language"][value="ar"]')).toBeChecked();
  await expect(page.locator("main")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: "بدء الإعداد", exact: true }).click();
  await page.locator('input[name="setup-language"][value="en"]').check();
  const english = page.getByRole("radio", { name: "English", exact: true });
  await english.focus();
  await english.press("ArrowLeft");
  const arabic = page.locator('input[name="setup-language"][value="ar"]');
  await expect(arabic).toBeChecked();
  await expect(arabic).toBeFocused();
  await expect(page.locator("main")).toHaveAttribute("dir", "rtl");
  for (const option of await page.locator('input[name="setup-language"]').all()) {
    const box = await option.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  }
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "test-results/onboarding-ar-mobile.png", fullPage: true });
  await english.check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("checkbox", { name: "I understand and agree" }).check();
  await page.getByRole("button", { name: "Enter Prime Fitness", exact: true }).click();
  await expect(page.getByRole("link", { name: "View my program" })).toHaveAttribute(
    "href",
    /\/train\?section=program/,
  );
  await expect(page.getByRole("alert")).toContainText("last confirmed settings", {
    timeout: 15000,
  });
  await expect(page.getByRole("heading", { name: "Your setup is complete" })).toBeVisible();
  blockProfileRefresh = false;
  await page.getByRole("button", { name: "Retry profile refresh" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
