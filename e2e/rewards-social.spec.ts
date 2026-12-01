import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { userId, exerciseId, type Row, fakeBackend } from "./support/fake-backend";
import {
  expectAlignedControls,
  feedPostFixture,
  trainingFeatures,
  paidCampaign,
} from "./support/helpers";

test("member-code discovery is opt-in and a reviewed friend request uses the social operation", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await trainingFeatures(context, { social: true });
  const friend = crypto.randomUUID();
  const state = {
    account: {
      member_id: userId,
      code: "PF-1234567890ABCDEF",
      discoverable: false,
      sharing: false,
    },
    friends: [] as Row[],
    blocked: [],
    challenges: [],
  };
  await context.route("**/rest/v1/rpc/social_action", (route) => {
    const body = route.request().postDataJSON();
    if (body._op === "lookup")
      return route.fulfill({ json: { member_id: friend, name: "Training Friend" } });
    if (body._op === "preferences") Object.assign(state.account, body._data);
    if (body._op === "request")
      state.friends = [
        { member_id: friend, name: "Training Friend", status: "pending", incoming: false },
      ];
    return route.fulfill({ json: state });
  });
  await page.goto("/rewards?section=community");
  await page.getByRole("button", { name: "Friends", exact: true }).click();
  await expect(page.getByText("PF-1234567890ABCDEF", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Find member", exact: true })).toBeDisabled();
  await page.getByLabel("Allow exact-code discovery and friend requests", { exact: true }).check();
  await page.getByLabel("Exact member code", { exact: true }).fill("pf-ABCDEF1234567890");
  await page.getByRole("button", { name: "Find member", exact: true }).click();
  await expect(page.getByText("Training Friend", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Send friend request", exact: true }).click();
  await expect(page.getByText("Request sent", { exact: false })).toBeVisible();
});

test("reactions on your posts badge Community and Feed until you open Feed", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await trainingFeatures(context, { social: true });
  // Two respects and a fire from others, plus the member's own reaction, which never counts.
  const mine = feedPostFixture({
    mine: true,
    author: "Member",
    respect: 2,
    fire: 2,
    reaction: "fire",
  });
  await context.route("**/rest/v1/rpc/feed_action", (route) =>
    route.fulfill({
      json:
        route.request().postDataJSON()._op === "list"
          ? { posts: [mine, feedPostFixture()], more: false, auto_share: false }
          : {},
    }),
  );
  await page.goto("/rewards");
  const community = page.getByRole("button", { name: /^Community/ });
  await expect(community.locator("[data-section-badge]")).toHaveText("3");
  await expect(community).toHaveAccessibleName(/^Community.*3 new reactions$/);
  await community.click();
  await expect(
    page.getByRole("button", { name: /^Feed/ }).locator("[data-section-badge]"),
  ).toHaveText("3");
  await page.getByRole("button", { name: /^Feed/ }).click();
  await expect(page.locator("[data-section-badge]")).toHaveCount(0);
  await page.goto("/rewards");
  await expect(page.getByRole("button", { name: "Community", exact: true })).toBeVisible();
  await expect(page.locator("[data-section-badge]")).toHaveCount(0);
});

test("the feed shows a friend's workout, reacts, goes offline cleanly and copies the workout", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await trainingFeatures(context, { social: true });
  const post = feedPostFixture();
  const calls: Row[] = [];
  let autoShare = false;
  await context.route("**/rest/v1/rpc/feed_action", (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    if (body._op === "auto_share") autoShare = body._data.on;
    if (body._op === "list")
      return route.fulfill({ json: { posts: [post], more: false, auto_share: autoShare } });
    return route.fulfill({ json: {} });
  });
  // Visiting Train once downloads the exercise library that "Do this workout" uses.
  await page.goto("/train");
  await expect(page.getByRole("button", { name: "Start workout", exact: true })).toBeVisible();
  await page.goto("/today");
  const circle = page.getByRole("region", { name: "Workout feed" });
  await expect(circle.getByRole("heading", { name: "From your circle" })).toBeVisible();
  await expect(circle.getByRole("article", { name: "Training Friend: Push day" })).toBeVisible();
  await page.goto("/rewards?section=community&community=feed");
  const card = page.getByRole("article", { name: "Training Friend: Push day" });
  await expect(card).toContainText("New best");
  await expect(card).toContainText("60 kg × 5");
  await expect(card).toContainText("2400 kg");
  const respect = card.getByRole("button", { name: /Respect/ });
  await respect.click();
  await expect(respect).toHaveAttribute("aria-pressed", "true");
  await expect(respect).toContainText("3");
  expect(calls.at(-1)).toEqual({ _op: "react", _data: { post_id: post.id, kind: "respect" } });
  await respect.click();
  await expect(respect).toHaveAttribute("aria-pressed", "false");
  expect(calls.at(-1)).toEqual({ _op: "react", _data: { post_id: post.id, kind: null } });
  const autoShareBox = page.getByLabel(/Post every finished workout automatically/);
  await autoShareBox.click();
  await expect(autoShareBox).toBeChecked();
  await expect
    .poll(() => calls.find((c) => c._op === "auto_share"))
    .toEqual({
      _op: "auto_share",
      _data: { on: true },
    });
  await context.setOffline(true);
  await expect(page.getByText("Connect to see your circle's workouts.")).toBeVisible();
  await context.setOffline(false);
  await card.getByRole("button", { name: "Do this workout", exact: true }).click();
  await expect(page).toHaveURL(/\/train/);
  await expect(page.getByText("Push day").first()).toBeVisible();
  await expect(page.getByText("Barbell Row").first()).toBeVisible();
});

test("the Arabic feed reads right to left with Arabic actions", async ({ page, context }) => {
  await fakeBackend(context, "ar");
  await trainingFeatures(context, { social: true });
  await context.route("**/rest/v1/rpc/feed_action", (route) =>
    route.fulfill({ json: { posts: [feedPostFixture()], more: false, auto_share: false } }),
  );
  await page.goto("/rewards?section=community&community=feed");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const card = page.getByRole("article", { name: "Training Friend: Push day" });
  await expect(card).toContainText("ضغط صدر");
  await expect(card).toContainText("أفضل رقم جديد");
  await expect(card.getByRole("button", { name: /احترام/ })).toBeVisible();
  await expect(card.getByRole("button", { name: "اعمل التمرين ده" })).toBeVisible();
});

test("closing notifications keeps unread state until explicitly marked", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.notifications = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      title_en: "Coach updated your plan",
      title_ar: "تحديث البرنامج",
      created_at: new Date().toISOString(),
      read_at: null,
      link: null,
    },
  ];
  await page.goto("/today");
  await page.getByRole("button", { name: "Notifications", exact: true }).first().click();
  await expect(page.getByText("Coach updated your plan", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(backend.tables.notifications[0]!.read_at).toBeNull();
  await page.getByRole("button", { name: "Notifications", exact: true }).first().click();
  await page.getByRole("button", { name: "Mark all read", exact: true }).click();
  await expect.poll(() => backend.tables.notifications![0]!.read_at).toBeTruthy();
});

for (const locale of ["en", "ar"] as const) {
  test(`Phase 4 progress rewards and community remain accurate and responsive in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    await trainingFeatures(context, { social: true });
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    backend.tables.member_pv_totals = [{ member_id: userId, points: 125 }];
    backend.tables.body_measurements = [
      {
        id: crypto.randomUUID(),
        member_id: userId,
        measured_on: "2026-11-01",
        weight_kg: 80,
        waist_cm: null,
        body_fat_pct: null,
      },
    ];
    backend.tables.rewards = [
      {
        id: crypto.randomUUID(),
        title_en: "Recovery session",
        title_ar: "جلسة تعافٍ",
        cost_pv: 50,
        stock: 2,
        active: true,
      },
    ];
    backend.tables.badges = [
      {
        code: "first",
        title_en: "First session",
        title_ar: "الجلسة الأولى",
        description_en: "Complete a workout",
        description_ar: "أكمل تمريناً",
        xp_bonus: 100,
        position: 1,
      },
    ];
    const ops: string[] = [];
    await context.route("**/rest/v1/rpc/social_action", (route) => {
      ops.push(route.request().postDataJSON()._op);
      return route.fulfill({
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
      });
    });
    await page.goto("/progress");
    await expect(page.locator("[data-stitch-progress-metrics] dd").first()).toHaveText("0");
    await expect(
      page.getByText(l("Front view", "الواجهة الأمامية"), { exact: true }),
    ).toBeVisible();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expectAlignedControls(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `artifacts/phase4-progress-${locale}.png`, fullPage: true });
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const spacing = await page.locator("[data-stitch-muscle-volume]").evaluate((section) => {
        const controls = section.querySelector("[data-muscle-controls]")!;
        const disclosure = section.querySelector("[data-muscle-breakdown]")!;
        return {
          vertical:
            disclosure.getBoundingClientRect().top - controls.getBoundingClientRect().bottom,
          row: parseFloat(getComputedStyle(controls).rowGap),
          column: parseFloat(getComputedStyle(controls).columnGap),
        };
      });
      expect(spacing.vertical).toBeGreaterThanOrEqual(16);
      expect(spacing.row).toBeGreaterThanOrEqual(12);
      expect(spacing.column).toBeGreaterThanOrEqual(12);
      await expectAlignedControls(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("[data-stitch-muscle-volume]").screenshot({
      path: `artifacts/spacing-muscle-volume-${locale}.png`,
      // Exclude fixed navigation from the stitched component-only review capture.
      style:
        '[data-studio-shell] > a[href="#main-content"], [data-studio-shell] > nav { visibility: hidden !important; }',
    });
    const session = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    backend.tables.workout_sessions = [
      {
        id: session,
        member_id: userId,
        title: "Imported strength",
        started_at: timestamp,
        finished_at: timestamp,
        origin: "import",
      },
    ];
    backend.tables.set_logs = [
      {
        id: crypto.randomUUID(),
        member_id: userId,
        session_id: session,
        exercise_id: exerciseId,
        reps: 5,
        weight_kg: 100,
        load_convention: "external_total",
        logging_mode: "weighted_reps",
        set_role: "working",
        side: "bilateral",
        created_at: timestamp,
      },
    ];
    await page.getByRole("button", { name: l("Strength", "القوة"), exact: true }).click();
    await expect(page.getByText("100 kg × 5", { exact: true })).toBeVisible();
    await expectAlignedControls(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/phase4-strength-${locale}.png`, fullPage: true });
    await page.getByRole("button", { name: l("Body", "الجسم"), exact: true }).click();
    await expect(page.locator("[data-stitch-body-metrics]")).toContainText("80");
    await expect(page.locator("[data-stitch-body-metrics]")).toContainText(
      l("Not recorded", "لم يُسجّل"),
    );
    await expectAlignedControls(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/phase4-body-${locale}.png`, fullPage: true });
    await page.goto("/rewards");
    await expect(page.locator("[data-stitch-reward-summary]")).toContainText(
      (125).toLocaleString(locale),
    );
    await expect(
      page.getByRole("button", { name: l("Level 91 Locked", "المستوى 91 مقفل"), exact: true }),
    ).toBeVisible();
    await expectAlignedControls(page);
    await page.screenshot({ path: `artifacts/phase4-journey-${locale}.png`, fullPage: true });
    await page
      .getByRole("button", { name: l("Reward shop", "متجر المكافآت"), exact: true })
      .click();
    await expect(
      page.getByText(l("Recovery session", "جلسة تعافٍ"), { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: l("Redeem", "استبدال"), exact: true }),
    ).toBeEnabled();
    await page.screenshot({ path: `artifacts/phase4-shop-${locale}.png`, fullPage: true });
    await page.getByRole("button", { name: l("Community", "المجتمع"), exact: true }).click();
    await expect(
      page.getByRole("navigation", { name: l("Community destinations", "وجهات المجتمع") }),
    ).toBeVisible();
    await page
      .getByRole("combobox", {
        name: l("Leaderboard & activity by Pod", "الصدارة والنشاط حسب المجموعة"),
      })
      .selectOption("pod");
    await expect(page.getByText("Coach Tarek", { exact: true })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/phase4-community-${locale}.png`, fullPage: true });
    await page.getByRole("button", { name: l("Friends", "الأصدقاء"), exact: true }).click();
    await expect(page.getByText("PF-1234567890ABCDEF", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: l("Challenges", "التحديات"), exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: l("Create a shared challenge", "إنشاء تحدٍ مشترك"),
        exact: true,
      }),
    ).toBeVisible();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expectAlignedControls(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/phase4-challenges-${locale}.png`, fullPage: true });
    expect(ops.every((op) => op === "state")).toBe(true);
    expect(backend.tables.redemptions ?? []).toHaveLength(0);
  });
}

test("Phase 4 unavailable reward and Pod reads never claim maximum rank or empty membership", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  await context.route("**/rest/v1/member_xp_totals**", (route) =>
    route.fulfill({ status: 503, json: { message: "Totals unavailable" } }),
  );
  let fail = true;
  await context.route("**/rest/v1/pods**", (route) =>
    fail ? route.fulfill({ status: 403, json: { message: "Pods unavailable" } }) : route.fallback(),
  );
  await page.goto("/rewards?section=community");
  await expect(page.locator("[data-stitch-reward-summary]")).toContainText(
    "Couldn't load your progress",
  );
  await expect(page.locator("[data-stitch-reward-summary]")).not.toContainText("Max level");
  await expect(page.getByRole("button", { name: "Retry Pod activity", exact: true })).toBeVisible({
    timeout: 15000,
  });
  await expect(
    page.getByText("Your leader will assign you to a Pod.", { exact: true }),
  ).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Retry Pod activity", exact: true }).click();
  await expect(
    page
      .getByRole("combobox", { name: "Leaderboard & activity by Pod" })
      .getByRole("option", { name: "Test Pod", exact: true }),
  ).toHaveCount(1);
});

test("million XP guide preserves Prime Legend at level 91 and max level at 100", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.member_xp_totals![0]!.xp = 842400;
  await page.goto("/rewards");
  await expect(
    page.getByRole("heading", { name: "Level 91 · Prime Legend", exact: true }),
  ).toBeVisible();
  const guide = page.getByRole("region", { name: "Earn your next level", exact: true });
  await page.getByRole("button", { name: "Jump to my level", exact: true }).click();
  await expect(page.locator('button[aria-current="step"]')).toBeFocused();
  expect(
    await page
      .getByLabel("100-level journey map", { exact: true })
      .evaluate((element) => element.scrollTop),
  ).toBeGreaterThan(0);
  await page.getByText("XP earning rules", { exact: true }).click();
  await expect(guide.getByText("+3,500 XP", { exact: true })).toBeVisible();
  await expect(guide.getByText("+650 XP", { exact: true })).toBeVisible();
  await expect(guide.getByText("+600 XP", { exact: true })).toBeVisible();
  await expect(guide.getByText("+1,500 XP", { exact: true })).toBeVisible();
  await expect(guide).toContainText("15+ minutes a day · up to 5 per week");
  await expect(guide.getByText("+1,000 XP", { exact: true })).toBeVisible();
  await expect(guide).toContainText("up to 1 per week, paid after it ends");
  await expect(guide).toContainText("19,150 XP a week");
  await expect(guide).toContainText("1,000,000 XP");
  await page.screenshot({ path: "test-results/xp-guide.png", fullPage: true });
  backend.tables.member_xp_totals![0]!.xp = 1000000;
  await page.reload();
  await page
    .getByRole("dialog", { name: "Level up!", exact: true })
    .getByRole("button", { name: "Keep going", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Level 100 · Prime Legend", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Level 100", exact: true })).toHaveAttribute(
    "aria-current",
    "step",
  );
});

test("reward retries reuse a durable request after a lost response and allow a separate purchase", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    reward = crypto.randomUUID();
  backend.tables.rewards = [
    { id: reward, title_en: "Test reward", title_ar: null, cost_pv: 10, stock: 2, active: true },
  ];
  backend.tables.member_pv_totals = [{ member_id: userId, points: 100 }];
  let lost = true;
  const requests: string[] = [];
  await context.route("**/rest/v1/rpc/request_redemption", async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body._request);
    let receipt = backend.tables.redemptions?.find((r) => r.id === body._request);
    if (!receipt) {
      receipt = {
        id: body._request,
        reward_id: body._reward,
        member_id: body._member,
        status: "pending",
        cost_pv: body._expected_cost,
        created_at: new Date().toISOString(),
      };
      (backend.tables.redemptions ??= []).push(receipt);
      backend.tables.rewards![0]!.stock = Number(backend.tables.rewards![0]!.stock) - 1;
      backend.tables.member_pv_totals![0]!.points =
        Number(backend.tables.member_pv_totals![0]!.points) - body._expected_cost;
    }
    if (lost) {
      lost = false;
      await route.abort("connectionfailed");
      return;
    }
    await route.fulfill({ json: receipt });
  });

  await page.goto("/rewards?section=shop");
  await page.getByRole("button", { name: "Redeem", exact: true }).click();
  await expect(
    page.getByText("Estimated remaining balance", { exact: true }).locator(".."),
  ).toContainText("90 PV");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Redeem", exact: true }).click();
  if (process.env["PW_UI_SCREENSHOTS"]) {
    await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({
      path: "artifacts/reward-confirmation-mobile.png",
      animations: "disabled",
    });
  }
  await page.getByRole("button", { name: "Confirm reward request", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Unconfirmed reward requests", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Request unconfirmed", exact: true }),
  ).toBeDisabled();
  backend.tables.rewards![0]!.cost_pv = 15;
  await page.reload();
  await page.getByRole("button", { name: "Check / retry request", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("not deduct PV again");
  await page.getByRole("button", { name: "Confirm saved request", exact: true }).click();
  // Repricing persists asynchronously; a transient rerender is not a server acknowledgement.
  await expect.poll(() => requests.length).toBe(2);
  await expect(
    page.getByRole("region", { name: "Unconfirmed reward requests", exact: true }),
  ).toHaveCount(0);
  expect(requests[0]).toBe(requests[1]);
  expect(backend.tables.redemptions).toHaveLength(1);
  expect(backend.tables.member_pv_totals![0]!.points).toBe(90);
  await page.getByRole("button", { name: "Redeem", exact: true }).click();
  await page.getByRole("button", { name: "Confirm reward request", exact: true }).click();
  await expect.poll(() => backend.tables.redemptions?.length).toBe(2);
  expect(requests[2]).not.toBe(requests[0]);
  expect(backend.tables.member_pv_totals![0]!.points).toBe(75);
});

for (const locale of ["en", "ar"] as const) {
  test(`weekly quests show server rewards and the campaign bonus in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    const quest = (name: string, progress: number, goal: number, awarded: boolean) => ({
      week_start: "2026-11-30",
      quest: name,
      progress,
      goal,
      xp: name === "week" ? 750 : 250,
      awarded,
      pays: true,
    });
    backend.tables.my_weekly_quests = [
      quest("workouts", 3, 3, true),
      quest("nutrition", 2, 5, false),
      quest("body", 1, 1, false),
      quest("week", 2, 3, false),
    ];
    await page.goto("/today");
    const reward = (key: string) => page.locator(`[data-quest-reward="${key}"]`);
    await expect(reward("q_workouts")).toHaveText("+250 XP");
    await expect(reward("q_nutrition")).toHaveText("+250 XP");
    // Done but not yet confirmed by the server.
    await expect(reward("q_body")).toHaveText(l("+250 XP after sync", "+250 XP بعد المزامنة"));
    await expect(
      page.getByText(
        l("Finish all three for a campaign bonus:", "أنجز الثلاث لمكافأة حملة الأسبوع:"),
      ),
    ).toBeVisible();

    backend.tables.my_weekly_quests = [
      quest("workouts", 3, 3, true),
      quest("nutrition", 5, 5, true),
      quest("body", 1, 1, true),
      quest("week", 3, 3, true),
    ];
    await page.reload();
    await expect(page.locator("[data-quest-campaign]")).toHaveText(
      l(
        "Campaign complete: +750 XP. New quests start Monday.",
        "اكتملت حملة الأسبوع: +750 XP. مهام جديدة يوم الاثنين.",
      ),
    );
    await expect(reward("q_body")).toHaveText("+250 XP");
  });
}

for (const locale of ["en", "ar"] as const) {
  test(`campaign complete plays once per paid week in ${locale}`, async ({ page, context }) => {
    const backend = await fakeBackend(context, locale);
    backend.tables.my_weekly_quests = paidCampaign;
    await page.goto("/today");
    const seal = page.locator("[data-campaign-seal]");
    await expect(seal).toBeVisible();
    await expect(seal).toContainText("+750 XP");
    // Decorative: hidden from assistive technology, never blocks taps.
    await expect(seal).toHaveAttribute("aria-hidden", "true");
    await expect(seal).toBeHidden({ timeout: 6000 });
    await page.reload();
    await expect(page.locator("[data-quest-campaign]")).toBeVisible();
    await expect(seal).toHaveCount(0);
  });
}

test("campaign complete stays still when celebrations are off", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  backend.tables.my_weekly_quests = paidCampaign;
  await context.addInitScript(() => localStorage.setItem("pf-celebrations", "off"));
  await page.goto("/today");
  await expect(page.locator("[data-quest-campaign]")).toContainText("Campaign complete");
  await expect(page.locator("[data-campaign-seal]")).toHaveCount(0);
});

test("campaign complete plays once per tab when storage is blocked", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  backend.tables.my_weekly_quests = paidCampaign;
  await context.addInitScript(() => {
    const { getItem, setItem } = Storage.prototype;
    Storage.prototype.getItem = function (key) {
      if (key.startsWith("pf-campaign-seen")) throw new DOMException("blocked", "SecurityError");
      return getItem.call(this, key);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("pf-campaign-seen")) throw new DOMException("blocked", "SecurityError");
      return setItem.call(this, key, value);
    };
  });
  await page.goto("/today");
  const seal = page.locator("[data-campaign-seal]");
  await expect(seal).toBeVisible();
  await expect(seal).toBeHidden({ timeout: 6000 });
  await page.getByRole("link", { name: "Nutrition", exact: true }).click();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.locator("[data-quest-campaign]")).toBeVisible();
  await expect(seal).toHaveCount(0);
});

test("approved rank emblems cache offline and appear in the exported story", async ({
  page,
  context,
}) => {
  await context.addInitScript(() =>
    Object.defineProperty(document.fonts, "ready", { get: () => new Promise(() => {}) }),
  );
  await fakeBackend(context);
  await page.goto("/rewards");
  const map = page.getByLabel("100-level journey map", { exact: true });
  for (const rank of ["Recruit", "Seeker", "Forged", "Guardian", "Vanguard", "Prime Legend"]) {
    const emblem = map.getByRole("img", { name: `${rank} rank emblem`, exact: true });
    await expect(emblem).toHaveCount(1);
    await expect
      .poll(() =>
        emblem.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0),
      )
      .toBe(true);
    await expect(emblem).toHaveAttribute("srcset", /128w, .*256w, .*512w/);
  }
  await page.getByRole("button", { name: "Level 91 Locked", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Level 91 · Prime Legend", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/rank-emblems-mobile.png", fullPage: true });
  const cachedEmblems = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const result: string[] = [];
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys()) {
        if (
          /(recruit|seeker|forged|guardian|vanguard|prime-legend)-(128|256|512)-.*\.webp$/.test(
            request.url,
          )
        )
          result.push(request.url);
      }
    return [...new Set(result)];
  });
  expect(cachedEmblems).toHaveLength(18);
  // Share lives in the rank card; an empty badge catalogue shows no section.
  await expect(
    page
      .locator("[data-stitch-reward-summary]")
      .getByRole("button", { name: "Share achievement", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Badges/ })).toHaveCount(0);
  await context.setOffline(true);
  expect(
    await page.evaluate(
      async (urls) =>
        (await Promise.all(urls.map(async (url) => (await fetch(url)).ok))).every(Boolean),
      cachedEmblems,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Share achievement", exact: true }).click();
  await expect(page.getByRole("link", { name: "Download PNG", exact: true })).toBeVisible();
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PNG", exact: true }).click();
  const download = await downloading;
  const base64 = readFileSync((await download.path())!).toString("base64");
  const result = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    // Only the emblem region: this fails if export silently omits the new art.
    const pixels = ctx.getImageData(340, 500, 400, 400).data;
    let gold = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i]! > 110 && pixels[i + 1]! > 65 && pixels[i]! > pixels[i + 2]! * 1.3) gold++;
    return { width: image.width, height: image.height, gold };
  }, base64);
  expect(result.width).toBe(1080);
  expect(result.height).toBe(1920);
  expect(result.gold).toBeGreaterThan(6000);
  await context.setOffline(false);
});

test("older unread notifications remain counted, pageable and eligible for mark all read", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.notifications = Array.from({ length: 21 }, (_, i) => ({
    id: crypto.randomUUID(),
    member_id: userId,
    created_at: new Date(Date.now() - i * 60000).toISOString(),
    title_en: i === 20 ? "Older unread coach notice" : "Read coach notice " + i,
    title_ar: null,
    read_at: i < 20 ? new Date().toISOString() : null,
    link: null,
  }));
  await page.goto("/today");
  await page.getByRole("button", { name: "Notifications", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mark all read", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Older", exact: true }).click();
  await expect(page.getByText("Older unread coach notice", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Mark all read", exact: true }).click();
  await expect.poll(() => backend.tables.notifications.filter((n) => !n.read_at).length).toBe(0);
  await expect(page.getByRole("button", { name: "Mark all read", exact: true })).toHaveCount(0);
});

test("crest reveal requires a new server level and never repeats on refresh", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.member_xp_totals![0]!.xp = 0;
  await page.goto("/today");
  await expect
    .poll(() => page.evaluate((id) => localStorage.getItem(`pf-level-${id}`), userId))
    .toBe("1");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  backend.tables.member_xp_totals![0]!.xp = 1000000;
  await page.reload();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("[data-ascension]")).toBeVisible();
  await page.getByRole("button", { name: "Keep going", exact: true }).click();
  await page.reload();
  await expect
    .poll(() => page.evaluate((id) => localStorage.getItem(`pf-level-${id}`), userId))
    .toBe("100");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const locale of ["en", "ar"] as const) {
  test(`six rank auras stay distinct static and within their footprint in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    await page.goto("/rewards");
    await page
      .getByRole("button", { name: locale === "ar" ? "الرحلة" : "Journey", exact: true })
      .click();
    const ranks = ["Recruit", "Seeker", "Forged", "Guardian", "Vanguard", "Prime Legend"];
    // The labeled map retains keyboard-accessible levels beside the decorative auras.
    const crests = page
      .getByLabel(locale === "ar" ? "خريطة رحلة المئة مستوى" : "100-level journey map", {
        exact: true,
      })
      .locator(".rank-crest");
    await expect(crests).toHaveCount(6);
    const blooms: number[] = [];
    for (let i = 0; i < ranks.length; i++) {
      const crest = crests.nth(i);
      await expect(crest).toHaveAttribute("data-rank", ranks[i]!);
      await expect(crest.getByRole("img")).toHaveAttribute("alt", /.+/);
      const state = await crest.evaluate((node) => {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return {
          width: rect.width,
          height: rect.height,
          bloom: Number(style.getPropertyValue("--crest-bloom")),
          before: getComputedStyle(node, "::before").animationName,
          after: getComputedStyle(node, "::after").animationName,
          loaded: (node.querySelector("img") as HTMLImageElement).naturalWidth > 0,
        };
      });
      expect(state).toMatchObject({
        width: 48,
        height: 48,
        before: "none",
        after: "none",
        loaded: true,
      });
      blooms.push(state.bloom);
    }
    expect(blooms.every((bloom, i) => i === 0 || bloom > blooms[i - 1]!)).toBe(true);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(
      await crests.evaluateAll((nodes) =>
        nodes.every((node) => node.getAnimations({ subtree: true }).length === 0),
      ),
    ).toBe(true);
    await page.emulateMedia({ forcedColors: "active" });
    expect(
      await crests.first().evaluate((node) => getComputedStyle(node, "::before").display),
    ).toBe("none");
    await page.emulateMedia({ forcedColors: "none" });
    if (locale === "en") {
      // Synthetic review board uses the actual component DOM/CSS at celebration size.
      await crests.evaluateAll((nodes) => {
        const board = document.createElement("section");
        board.id = "rank-aura-review";
        board.style.cssText =
          "display:grid;grid-template-columns:repeat(3,1fr);gap:32px;padding:40px;background:#0f172a;width:960px;color:#f1f5f9";
        for (const node of nodes) {
          const cell = document.createElement("div");
          cell.style.cssText =
            "display:grid;justify-items:center;gap:16px;padding:24px;background:#1e293b;border-radius:16px";
          const crest = node.cloneNode(true) as HTMLElement;
          crest.style.cssText = "--crest-size:160px;width:160px;height:160px";
          const img = crest.querySelector("img")!;
          img.width = 160;
          img.height = 160;
          img.sizes = "160px";
          const label = document.createElement("p");
          label.textContent = node.getAttribute("data-rank");
          cell.append(crest, label);
          board.append(cell);
        }
        document.body.prepend(board);
      });
      await page
        .locator("#rank-aura-review img")
        .evaluateAll((images) =>
          Promise.all(images.map((image) => (image as HTMLImageElement).decode())),
        );
      await page.locator("#rank-aura-review").screenshot({ path: "artifacts/six-rank-auras.png" });
    }
  });
}

test("badges show rarity artwork and celebrate a newly earned badge once", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const badge = (code: string, title_en: string, position: number) => ({
    code,
    title_en,
    title_ar: title_en,
    description_en: `Earn ${title_en}`,
    description_ar: `Earn ${title_en}`,
    xp_bonus: 7500,
    position,
  });
  backend.tables.badges = [
    badge("first_workout", "First Rep", 1),
    badge("food_30", "Nutrition Discipline", 2),
    badge("workouts_50", "Forged in Iron", 3),
    badge("workouts_100", "Centurion", 4),
  ];
  backend.tables.member_badges = [
    { member_id: userId, badge_code: "first_workout", unlocked_at: "2026-11-01T10:00:00Z" },
  ];
  backend.tables.member_activity_credits = [{ member_id: userId, kind: "workout", credits: 12 }];
  await page.goto("/rewards");
  const earned = page.getByRole("button", { name: /First Rep/ });
  await expect(earned.locator(".badge-art")).toHaveAttribute("data-rarity", "common");
  await expect(earned.locator("img")).toHaveAttribute("src", /first_workout-256/);
  const locked = page.getByRole("button", { name: /Centurion/ });
  await expect(locked.locator(".badge-art")).toHaveAttribute("data-locked", "true");
  await expect(locked).toContainText("Legendary");
  await expect(locked).toContainText("12 / 100");
  await expect(page.getByRole("button", { name: /Nutrition Discipline/ })).toContainText("0 / 30");
  await expect(earned).not.toContainText("/");
  await locked.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Unlock to earn +7,500 XP");
  await page.keyboard.press("Escape");
  // Earning a badge after the first read celebrates it once, then never again.
  backend.tables.member_badges.push({
    member_id: userId,
    badge_code: "workouts_100",
    unlocked_at: "2026-11-24T10:00:00Z",
  });
  await page.reload();
  const unlock = page.getByRole("status").filter({ hasText: "New badge" });
  await expect(unlock).toContainText("Centurion");
  await expect(unlock).toContainText("Legendary");
  await unlock.getByRole("button", { name: "Dismiss" }).click();
  await expect(unlock).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /Centurion/ })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "New badge" })).toHaveCount(0);
});

test("celebration settings: reduced motion plays subtly and Off shows plain text", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.badges = [
    {
      code: "first_food",
      title_en: "First Fuel",
      title_ar: "أول وقود",
      description_en: "Log food",
      description_ar: "سجل الطعام",
      xp_bonus: 500,
      position: 1,
    },
    {
      code: "first_body",
      title_en: "First Check",
      title_ar: "أول قياس",
      description_en: "Body check",
      description_ar: "قياس",
      xp_bonus: 500,
      position: 2,
    },
  ];
  backend.tables.member_badges = [];
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/today");
  // With no saved choice, a reduced-motion device gets Subtle.
  await expect(page.locator("html")).toHaveAttribute("data-celebrate", "subtle");
  backend.tables.member_badges.push({
    member_id: userId,
    badge_code: "first_food",
    unlocked_at: "2026-11-24T10:00:00Z",
  });
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "New badge" })).toContainText(
    "First Fuel",
  );
  // Off: no badge card, just a plain message, and it never repeats.
  await page.evaluate(() => localStorage.setItem("pf-celebrations", "off"));
  backend.tables.member_badges.push({
    member_id: userId,
    badge_code: "first_body",
    unlocked_at: "2026-11-24T11:00:00Z",
  });
  await page.reload();
  await expect(page.getByText("New badge: First Check")).toBeVisible();
  await expect(page.locator(".badge-unlock-card")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("New badge: First Check")).toHaveCount(0);
});

test("leaderboard always shows an opted-in member, at 0 XP and outside the top 50", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const day = new Date(`${today}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  const week_start = day.toISOString().slice(0, 10);
  backend.tables.profiles![0]!.leaderboard_opt_in = true;
  backend.tables.leaderboard_weekly = [];
  await page.goto("/rewards?section=community&community=leaderboard");
  const board = page.locator("#community-leaderboard");
  // Opted in but no XP yet this week: still listed, at 0 XP.
  await expect(board.getByRole("listitem")).toHaveText(/1\s*You\s*0 XP/);
  backend.tables.leaderboard_weekly = [
    { member_id: "behind", xp: 900, display_name: null, opted_in: true, week_start },
    { member_id: "hidden", xp: 2000, display_name: null, opted_in: false, week_start },
    ...Array.from({ length: 50 }, (_, i) => ({
      member_id: `member-${i}`,
      xp: 5000 - i,
      display_name: `Member ${i}`,
      opted_in: true,
      week_start,
    })),
    // Ten more ahead of the member; "hidden" and "behind" above must not count.
    ...Array.from({ length: 10 }, (_, i) => ({
      member_id: `ahead-${i}`,
      xp: 1300 + i,
      display_name: null,
      opted_in: true,
      week_start,
    })),
    { member_id: userId, xp: 1200, display_name: "Test Athlete", opted_in: true, week_start },
  ];
  await page.reload();
  await expect(board.getByRole("listitem")).toHaveCount(51);
  await expect(board.getByRole("listitem").last()).toHaveText(/61\s*You\s*1,200 XP/);
  // No row yet this week: 0 XP, behind everyone opted in with XP (50 + 10 + "behind").
  backend.tables.leaderboard_weekly = backend.tables.leaderboard_weekly.filter(
    (r) => r.member_id !== userId,
  );
  await page.reload();
  await expect(board.getByRole("listitem").last()).toHaveText(/62\s*You\s*0 XP/);
});

test("mission debrief shows confirmed XP, then the held level-up forges with a rolling number", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { social: true });
  const shares: Row[] = [];
  await context.route("**/rest/v1/rpc/feed_action", (route) => {
    shares.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: crypto.randomUUID() } });
  });
  const version = crypto.randomUUID();
  backend.tables.program_assignments = [
    { id: crypto.randomUUID(), member_id: userId, program_version_id: version, active: true },
  ];
  backend.tables.program_versions = [
    {
      id: version,
      name: "Debrief",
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
  // An earlier session's best (40 kg × 8), so 50 kg × 8 is a new best while training.
  backend.tables.set_logs = [
    {
      id: "00000000-0000-4000-8000-0000000000b1",
      member_id: userId,
      session_id: "00000000-0000-4000-8000-0000000000b2",
      exercise_id: exerciseId,
      set_number: 1,
      weight_kg: 40,
      reps: 8,
      set_role: "working",
      logging_mode: "weighted_reps",
      side: "bilateral",
      load_convention: "external_total",
      created_at: "2026-11-20T10:00:00+00:00",
    },
  ];
  // The device has already seen level 2, so a later level is a real level-up.
  await context.addInitScript((id) => localStorage.setItem(`pf-level-${id}`, "2"), userId);
  await page.goto("/train?section=program");
  await page.getByRole("button", { name: "Start this day", exact: true }).click();
  const row = page.getByRole("group", { name: "Planned set 1", exact: true });
  await row.getByLabel("kg", { exact: true }).fill("50");
  await row.getByLabel("Reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Log set 1", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Completed sets" }).getByText("New best", { exact: true }),
  ).toBeVisible();
  // After the finish the server counts this week's quests and the streak.
  backend.tables.my_weekly_quests = [
    { quest: "workouts", progress: 3, goal: 3, xp: 250, awarded: true, pays: true },
    { quest: "nutrition", progress: 2, goal: 5, xp: 250, awarded: false, pays: true },
    { quest: "body", progress: 0, goal: 1, xp: 250, awarded: false, pays: true },
  ];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  backend.tables.member_activity_days = [0, 1, 2].map((i) => ({
    member_id: userId,
    activity_date: new Date(Date.parse(`${today}T12:00:00Z`) - i * 86400000)
      .toISOString()
      .slice(0, 10),
  }));
  // The server confirms this workout's XP (300 → 3,800, level 2 → 5).
  backend.tables.member_xp_totals![0]!.xp = 3800;
  // The finish awards the workout, a quest and the full week in one transaction (same time);
  // an earlier food event must not count toward this workout.
  await expect.poll(() => backend.tables.workout_sessions!.length).toBe(1);
  const session = String(backend.tables.workout_sessions![0]!.id);
  const at = "2026-11-27T10:00:00.123456+00:00";
  backend.tables.xp_events = [
    {
      id: 1,
      member_id: userId,
      amount: 20,
      source: "food",
      source_ref: "x",
      created_at: "2026-11-27T08:00:00+00:00",
    },
    {
      id: 2,
      member_id: userId,
      amount: 50,
      source: "workout",
      source_ref: session,
      created_at: at,
    },
    {
      id: 3,
      member_id: userId,
      amount: 250,
      source: "quest",
      source_ref: "2026-11-23:workouts",
      created_at: at,
    },
    {
      id: 4,
      member_id: userId,
      amount: 750,
      source: "quest_week",
      source_ref: "2026-11-23",
      created_at: at,
    },
  ];
  await page.getByRole("button", { name: "Finish workout", exact: true }).click();
  await page.getByRole("button", { name: "Save workout", exact: true }).click();
  const complete = page.locator("[data-workout-complete]");
  await expect(complete).toContainText("Mission complete");
  await expect(complete).toContainText("+1,050 XP");
  const breakdown = complete.getByRole("list", { name: "XP from this workout" });
  await expect(breakdown.getByRole("listitem")).toHaveText([
    /Workout\s*\+50 XP/,
    /Weekly quest\s*\+250 XP/,
    /All weekly quests\s*\+750 XP/,
  ]);
  const week = complete.getByRole("region", { name: "This week" });
  await expect(week).toContainText("3-day streak");
  await expect(week.getByRole("listitem")).toHaveText([/3 \/ 3/, /2 \/ 5/, /0 \/ 1/]);
  // The level-up waits for the debrief, then plays once.
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveCount(0);
  await expect(dialog).toBeVisible({ timeout: 8000 });
  await expect(dialog.locator("[data-forged]")).toBeVisible();
  await expect(dialog.locator(".level-drop .sr-only")).toHaveText("5");
  await expect(dialog.getByRole("button", { name: "Keep going" })).toBeFocused();
  await dialog.getByRole("button", { name: "Keep going" }).click();
  await expect(dialog).toHaveCount(0);
  // Sound is offered once, on the first debrief.
  const sound = complete.getByRole("region", { name: "Celebration sound" });
  await sound.getByRole("button", { name: "Turn on sound", exact: true }).click();
  await expect(sound).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("pf-celebration-sound"))).toBe("on");
  // The workout card: story by default, square on request, shared as one PNG file.
  await page.evaluate(() => {
    const w = window as unknown as { shared?: string };
    Object.assign(navigator, {
      canShare: () => true,
      share: async ({ files }: { files: File[] }) => {
        w.shared = `${files[0]!.name} ${files[0]!.type} ${files.length}`;
      },
    });
  });
  await complete.getByRole("button", { name: "Share workout", exact: true }).click();
  const share = page.getByRole("dialog", { name: "Your workout card" });
  const card = share.getByRole("img");
  await expect(card).toHaveAttribute("alt", /Duration \d+ min, Volume \d+ kg, Working sets \d+/);
  const size = () =>
    card.evaluate((img: HTMLImageElement) => `${img.naturalWidth}x${img.naturalHeight}`);
  await expect.poll(size).toBe("1080x1920");
  await share.getByRole("radio", { name: "Square", exact: true }).click();
  await expect(share.getByRole("radio", { name: "Square" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect.poll(size).toBe("1080x1080");
  await share.getByRole("button", { name: "Share", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { shared?: string }).shared))
    .toBe("prime-fitness-workout.png image/png 1");
  await page.keyboard.press("Escape");
  // Posting to the feed sends only the session and the chosen audience.
  await complete.getByRole("button", { name: "Post to feed", exact: true }).click();
  const posting = page.getByRole("dialog", { name: "Post this workout" });
  await posting.getByRole("radio", { name: "Friends and pod" }).click();
  await posting.getByRole("button", { name: "Post", exact: true }).click();
  await expect(posting.getByText("Posted.")).toBeVisible();
  expect(shares).toEqual([
    {
      _op: "share",
      _data: { session_id: backend.tables.workout_sessions![0]!.id, audience: "both" },
    },
  ]);
});

test("rank-up plays the ascension and a new badge leaves a dot on Rewards until opened", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.badges = [
    {
      code: "first_workout",
      title_en: "First Rep",
      title_ar: "أول تكرار",
      description_en: "Finish a workout",
      description_ar: "أنهِ تمريناً",
      xp_bonus: 500,
      position: 1,
    },
  ];
  backend.tables.member_badges = [];
  await context.addInitScript((id) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(`pf-level-${id}`, "15");
    localStorage.setItem(`pf-level-${id}-rank`, "Recruit");
    localStorage.setItem(`pf-earned-badges-${id}`, "[]");
  }, userId);
  // Level 16 is the first Seeker level.
  backend.tables.member_xp_totals![0]!.xp = backend.tables.level_thresholds!.find(
    (row) => row.level === 16,
  )!.xp_required as number;
  backend.tables.member_badges.push({
    member_id: userId,
    badge_code: "first_workout",
    unlocked_at: "2026-11-24T10:00:00Z",
  });
  await page.goto("/today");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("[data-ascension]")).toBeVisible();
  await expect(dialog).toContainText("Seeker");
  await dialog.getByRole("button", { name: "Keep going" }).click();
  // The badge follows the rank-up, then the Rewards tab keeps a dot.
  await expect(page.getByRole("status").filter({ hasText: "New badge" })).toContainText(
    "First Rep",
  );
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(nav.getByRole("img", { name: "New badge" })).toBeVisible();
  await nav.getByRole("link", { name: /Rewards/ }).click();
  await expect(nav.getByRole("img", { name: "New badge" })).toHaveCount(0);
});

test("leaderboard arrows show places moved since the last visit", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const day = new Date(`${today}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  const week_start = day.toISOString().slice(0, 10);
  backend.tables.profiles![0]!.leaderboard_opt_in = true;
  const rival = { member_id: "rival", display_name: "Rival", opted_in: true, week_start };
  const me = { member_id: userId, display_name: "Test Athlete", opted_in: true, week_start };
  // The fake backend does not sort, so rows are listed in board order.
  backend.tables.leaderboard_weekly = [
    { ...rival, xp: 900 },
    { ...me, xp: 500 },
  ];
  await page.goto("/rewards?section=community&community=leaderboard");
  const board = page.locator("#community-leaderboard");
  await expect(board.getByRole("listitem")).toHaveCount(2);
  await expect(board.getByRole("img", { name: /since your last visit/ })).toHaveCount(0);
  backend.tables.leaderboard_weekly = [
    { ...me, xp: 1200 },
    { ...rival, xp: 900 },
  ];
  await page.reload();
  await expect(board.getByRole("listitem").first()).toContainText("You");
  await expect(board.getByRole("img", { name: "Up 1 since your last visit" })).toBeVisible();
  await expect(board.getByRole("img", { name: "Down 1 since your last visit" })).toBeVisible();
});

test("running challenges say XP comes after the end date", async ({ page, context }) => {
  await fakeBackend(context);
  await trainingFeatures(context, { social: true });
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", {
      timeZone: "Africa/Cairo",
    });
  const challenge = (title: string, starts: number, ends: number) => ({
    id: crypto.randomUUID(),
    owner_id: userId,
    title,
    metric: "cardio_minutes",
    goal: 120,
    starts_on: day(starts),
    ends_on: day(ends),
    status: "completed",
    completed_at: new Date().toISOString(),
    progress: 130,
    participation: "accepted",
    participants: 2,
  });
  const state = {
    account: { member_id: userId, code: "PF-1234567890ABCDEF", discoverable: false, sharing: true },
    friends: [],
    blocked: [],
    challenges: [challenge("Running week", -2, 4), challenge("Last week", -10, -3)],
  };
  await context.route("**/rest/v1/rpc/social_action", (route) => route.fulfill({ json: state }));
  await page.goto("/rewards?section=community");
  await page.getByRole("button", { name: "Challenges", exact: true }).click();
  const note = page.getByText("Challenge XP is added after the end date", { exact: false });
  await expect(page.getByRole("heading", { name: "Running week", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Last week", exact: true })).toBeVisible();
  await expect(note).toHaveCount(1);
});
