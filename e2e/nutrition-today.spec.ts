import { test, expect } from "@playwright/test";
import { userId, exerciseId, type Row, fakeBackend } from "./support/fake-backend";
import { expectAlignedControls, trainingFeatures } from "./support/helpers";

test("a member picks a water goal only while the coach has set none", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  backend.tables.nutrition_targets![0]!.water_ml = null;
  await page.goto("/nutrition");
  const goal = page.getByLabel("Daily water goal");
  await goal.selectOption("3000");
  await expect(page.getByText(/0\s*\/ 3000\s*ml/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Daily water goal")).toHaveValue("3000");
  // A coach target replaces the member's own goal and hides the picker.
  backend.tables.nutrition_targets![0]!.water_ml = 2500;
  await page.reload();
  await expect(page.getByText(/0\s*\/ 2500\s*ml/)).toBeVisible();
  await expect(page.getByLabel("Daily water goal")).toHaveCount(0);
});

test("scanner availability failures have an explicit retry instead of disappearing", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  let unavailable = true;
  await context.route("**/rest/v1/rpc/get_training_features", (route) =>
    unavailable
      ? route.fulfill({ status: 503, json: { message: "Feature check unavailable" } })
      : route.fulfill({ json: { food_scanning: true } }),
  );
  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Add food", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText(
    "Could not check food scanning availability",
  );
  unavailable = false;
  await dialog.getByRole("button", { name: "Retry scanner availability", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Scan barcode or nutrition label", exact: true })
    .click();
  await expect(dialog.getByLabel("Barcode number", { exact: true })).toBeVisible();
});

test("label scan review fills the normal food editor without saving unconfirmed macros", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { food_scanning: true });
  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Add food", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Scan barcode or nutrition label", exact: true })
    .click();
  const scanner = dialog.locator("section").filter({
    has: page.getByRole("button", { name: "Scan barcode or nutrition label", exact: true }),
  });
  await scanner
    .getByLabel("Label text (optional manual paste)", { exact: true })
    .fill("Energy 120 kcal\nProtein 4 g\nCarbs 15 g\nTotal fat 2 g");
  await scanner.getByRole("button", { name: "Read pasted label", exact: true }).click();
  await scanner.getByLabel("Food name", { exact: true }).fill("Reviewed label");
  await scanner
    .getByLabel("Serving basis, e.g. 100 g or 1 bottle", { exact: true })
    .fill("1 bottle");
  await expect(
    scanner.getByRole("button", { name: "Use reviewed values in food editor", exact: true }),
  ).toBeDisabled();
  expect(backend.tables.food_logs).toHaveLength(0);
  await scanner
    .getByLabel("I reviewed the serving and all nutrient values", { exact: true })
    .check();
  await scanner
    .getByRole("button", { name: "Use reviewed values in food editor", exact: true })
    .click();
  expect(backend.tables.food_logs).toHaveLength(0);
  await dialog.getByRole("button", { name: "Add food", exact: true }).click();
  await expect.poll(() => backend.tables.food_logs?.length).toBe(1);
  expect(backend.tables.food_logs![0]).toMatchObject({
    name: "Reviewed label",
    calories: 120,
    protein_g: 4,
    carbs_g: 15,
    fat_g: 2,
  });
});

test("native food edits keep their ID and recover deletion across refresh and a lost Undo response", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    id = crypto.randomUUID();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  backend.tables.food_logs = [
    {
      id,
      member_id: userId,
      log_date: day,
      meal: "breakfast",
      name: "Oats",
      calories: 200,
      protein_g: 10,
      carbs_g: 30,
      fat_g: 5,
      revision: 1,
    },
  ];
  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Edit Oats", exact: true }).click();
  await page.getByLabel("Calories", { exact: true }).fill("350");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect.poll(() => backend.tables.food_logs![0]!.calories).toBe(350);
  expect(backend.tables.food_logs).toHaveLength(1);
  expect(backend.tables.food_logs![0]!.id).toBe(id);
  await page.getByRole("button", { name: "Delete Oats", exact: true }).click();
  await expect.poll(() => backend.tables.food_logs!.length).toBe(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Undo delete Oats", exact: true })).toBeVisible();
  if (process.env["PW_UI_SCREENSHOTS"]) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: "artifacts/nutrition-food-recovery-mobile.png" });
  }
  backend.loseFoodResponse();
  await page.getByRole("button", { name: "Undo delete Oats", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(backend.tables.food_logs).toHaveLength(1);
  await page.getByRole("button", { name: "Undo delete Oats", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Deleted food recovery", exact: true }),
  ).toHaveCount(0);
  expect(backend.tables.food_logs).toHaveLength(1);
  expect(backend.tables.food_logs![0]).toMatchObject({
    id,
    calories: 350,
    revision: 4,
    log_date: day,
  });
});

test("cancelling a food edit restores the unfinished add draft and its validation error", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const id = crypto.randomUUID();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  backend.tables.food_logs = [
    {
      id,
      member_id: userId,
      log_date: day,
      meal: "breakfast",
      name: "Oats",
      calories: 200,
      protein_g: 10,
      carbs_g: 30,
      fat_g: 5,
      revision: 1,
    },
  ];
  await page.goto("/nutrition?entry=quick");
  await page.getByLabel("Food", { exact: true }).fill("Unsaved shake");
  await page.getByLabel("Calories", { exact: true }).fill("bad");
  await page.getByLabel("Protein", { exact: true }).fill("40");
  await page.getByLabel("Portion multiplier", { exact: true }).fill("2");
  await page.getByRole("dialog").getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit Oats", exact: true }).click();
  await expect(page.getByLabel("Food", { exact: true })).toHaveValue("Oats");
  await expect(page.getByLabel("Portion multiplier", { exact: true })).toHaveValue("1");
  await page.getByLabel("Calories", { exact: true }).fill("350");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.getByLabel("Food", { exact: true })).toHaveValue("Unsaved shake");
  await expect(page.getByLabel("Calories", { exact: true })).toHaveValue("bad");
  await expect(page.getByLabel("Protein", { exact: true })).toHaveValue("40");
  await expect(page.getByLabel("Portion multiplier", { exact: true })).toHaveValue("2");
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  expect(backend.tables.food_logs).toHaveLength(1);
  expect(backend.tables.food_logs![0]).toMatchObject({ id, calories: 200, revision: 1 });
});

test("offline food edit delete and Undo retain one identity before and after acknowledgement", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    id = crypto.randomUUID();
  await trainingFeatures(context, { offline: true });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  backend.tables.food_logs = [
    {
      id,
      member_id: userId,
      log_date: day,
      meal: "breakfast",
      name: "Oats",
      calories: 200,
      protein_g: 10,
      carbs_g: 30,
      fat_g: 5,
      revision: 1,
    },
  ];
  await page.goto("/nutrition");
  await expect(page.getByRole("button", { name: "Edit Oats", exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  // ready resolves before clients.claim(); an offline reload needs a controlled page.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Edit Oats", exact: true }).click();
  await page.getByLabel("Calories", { exact: true }).fill("350");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("button", { name: "Delete Oats", exact: true }).click();
  // Reload only once the delete is saved locally, which is when Undo appears.
  await expect(page.getByRole("button", { name: "Undo delete Oats", exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Undo delete Oats", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit Oats", exact: true })).toBeVisible();
  expect(backend.tables.food_logs![0]!.calories).toBe(200);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => backend.tables.food_logs![0]?.revision).toBe(4);
  expect(backend.tables.food_logs).toHaveLength(1);
  expect(backend.tables.food_logs![0]!.id).toBe(id);
  await page.getByRole("button", { name: "Delete Oats", exact: true }).click();
  await expect.poll(() => backend.tables.food_logs!.length).toBe(0);
  await expect(page.getByRole("button", { name: "Undo delete Oats", exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Undo delete Oats", exact: true }).click();
  await expect.poll(() => backend.tables.food_logs![0]?.revision).toBe(6);
  expect(backend.tables.food_logs).toHaveLength(1);
  expect(backend.tables.food_logs![0]).toMatchObject({ id, calories: 350 });
});

test("portions save consumed totals once and offline water Undo survives sync and refresh", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    id = crypto.randomUUID(),
    day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  await trainingFeatures(context, { offline: true });
  backend.tables.water_logs = [{ id, member_id: userId, log_date: day, ml: 250, revision: 1 }];
  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Add food", exact: true }).first().click();
  await page.getByRole("button", { name: "Quick macros", exact: true }).click();
  await page.getByLabel("Food", { exact: true }).fill("Portioned oats");
  await page.getByLabel("Calories", { exact: true }).fill("200");
  await page.getByLabel("Protein", { exact: true }).fill("10");
  await page.getByLabel("Portion multiplier", { exact: true }).fill("2");
  const portionSummary = page
    .getByRole("dialog")
    .getByRole("status")
    .filter({ hasText: "Total to save" });
  await expect(portionSummary).toContainText("400 kcal");
  await page.getByLabel("Portion multiplier", { exact: true }).fill("1.5");
  await expect(portionSummary).toContainText("300 kcal");
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/nutrition-portions-mobile.png" });
  await page.getByRole("dialog").getByRole("button", { name: "Add food", exact: true }).click();
  await expect.poll(() => backend.tables.food_logs?.[0]?.calories).toBe(300);
  await page.getByRole("button", { name: "Edit Portioned oats", exact: true }).click();
  await expect(page.getByLabel("Portion multiplier", { exact: true })).toHaveValue("1");
  await expect(page.getByLabel("Calories", { exact: true })).toHaveValue("300");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("button", { name: "Add food", exact: true }).first().click();
  await page.getByRole("button", { name: "Quick macros", exact: true }).click();
  await page.getByLabel("Food", { exact: true }).fill("Portion favorite");
  await page.getByLabel("Calories", { exact: true }).fill("100");
  await page.getByLabel("Portion multiplier", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await page.getByRole("button", { name: "Save custom food", exact: true }).click();
  await expect.poll(() => backend.tables.saved_meals?.length).toBe(1);
  expect(backend.tables.saved_meals[0]).toMatchObject({ items: [{ calories: 200 }] });
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Manage water entries", exact: true }).click();
  await page.getByRole("button", { name: "Edit water entry 1", exact: true }).click();
  await page.getByLabel("Water amount (ml)", { exact: true }).fill("750");
  await page.getByRole("button", { name: "Save water changes", exact: true }).click();
  await page.getByRole("button", { name: "Delete water entry 1", exact: true }).click();
  // A click starts an asynchronous IndexedDB transaction; only reload after the
  // recovery action confirms that its deletion and Undo record were persisted.
  await expect(
    page.getByRole("button", { name: "Undo water deletion 750 ml", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Manage water entries (1)", exact: true }).click();
  await page.getByRole("button", { name: "Undo water deletion 750 ml", exact: true }).click();
  expect(backend.tables.water_logs[0]!.ml).toBe(250);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => backend.tables.water_logs[0]?.revision).toBe(4);
  await page.getByRole("button", { name: "Delete water entry 1", exact: true }).click();
  await expect.poll(() => backend.tables.water_logs.length).toBe(0);
  // Server deletion can finish before the local recovery receipt is committed.
  await expect(
    page.getByRole("button", { name: "Undo water deletion 750 ml", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Manage water entries (1)", exact: true }).click();
  await page.getByRole("button", { name: "Undo water deletion 750 ml", exact: true }).click();
  await expect.poll(() => backend.tables.water_logs[0]?.revision).toBe(6);
  expect(backend.tables.water_logs).toHaveLength(1);
  expect(backend.tables.water_logs[0]).toMatchObject({ id, ml: 750 });
});

test("native water edits retain invalid values and lost Undo acknowledgements cannot duplicate entries", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    id = crypto.randomUUID(),
    day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  backend.tables.water_logs = [{ id, member_id: userId, log_date: day, ml: 250, revision: 1 }];
  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Manage water entries", exact: true }).click();
  await page.getByRole("button", { name: "Edit water entry 1", exact: true }).click();
  await page.getByLabel("Water amount (ml)", { exact: true }).fill("-5");
  await page.getByRole("button", { name: "Save water changes", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Water amount (ml)", { exact: true })).toHaveValue("-5");
  await page.getByLabel("Water amount (ml)", { exact: true }).fill("600");
  await page.getByRole("button", { name: "Save water changes", exact: true }).click();
  await expect.poll(() => backend.tables.water_logs[0]!.ml).toBe(600);
  await page.getByRole("button", { name: "Delete water entry 1", exact: true }).click();
  await expect.poll(() => backend.tables.water_logs.length).toBe(0);
  await page.reload();
  await page.getByRole("button", { name: "Manage water entries (1)", exact: true }).click();
  backend.loseWaterResponse();
  if (process.env["PW_UI_SCREENSHOTS"]) {
    await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({ path: "artifacts/water-recovery-mobile.png", animations: "disabled" });
  }
  await page.getByRole("button", { name: "Undo water deletion 600 ml", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Undo water deletion 600 ml", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Deleted water recovery", exact: true }),
  ).toHaveCount(0);
  expect(backend.tables.water_logs).toHaveLength(1);
  expect(backend.tables.water_logs[0]).toMatchObject({ id, ml: 600, revision: 4 });
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 794 });
  await page.getByRole("button", { name: "إدارة سجلات المياه", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 0.99 });
  expect(
    await page
      .getByRole("dialog")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({
      path: "artifacts/water-entries-ar-mobile.png",
      animations: "disabled",
    });
});

for (const locale of ["en", "ar"] as const) {
  test(`Phase 3 and 4 enhancements convert servings and preserve community drafts in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale),
      l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await trainingFeatures(context, { social: true });
    backend.tables.foods = [
      {
        id: crypto.randomUUID(),
        name_en: "Metric oats",
        name_ar: "شوفان",
        serving: "100 g",
        calories: 200,
        protein_g: 10,
        carbs_g: 30,
        fat_g: 5,
        active: true,
      },
    ];
    backend.tables.member_pv_totals = [{ member_id: userId, points: 100 }];
    backend.tables.rewards = [
      {
        id: crypto.randomUUID(),
        title_en: "Affordable reward",
        title_ar: "مكافأة متاحة",
        cost_pv: 50,
        stock: 2,
        active: true,
      },
      {
        id: crypto.randomUUID(),
        title_en: "Expensive reward",
        title_ar: "مكافأة مرتفعة",
        cost_pv: 200,
        stock: 2,
        active: true,
      },
    ];
    await context.route("**/rest/v1/rpc/social_action", (route) =>
      route.fulfill({
        json: {
          account: {
            member_id: userId,
            code: "PF-1234567890ABCDEF",
            discoverable: true,
            sharing: true,
          },
          friends: [],
          blocked: [],
          challenges: [],
        },
      }),
    );
    await page.goto("/nutrition");
    await page.getByRole("button", { name: l("Add food", "إضافة طعام"), exact: true }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: l("Search", "بحث"), exact: true }).click();
    await sheet
      .getByRole("textbox", { name: l("Search foods…", "ابحث عن طعام…"), exact: true })
      .fill("Metric");
    await sheet.getByRole("button", { name: /Metric oats|شوفان/ }).click();
    await sheet.getByLabel(l("Amount unit", "وحدة الكمية"), { exact: true }).selectOption("g");
    await sheet.getByLabel(l("Amount (g)", "الكمية (g)"), { exact: true }).fill("50");
    await sheet.screenshot({ path: `artifacts/phase34-food-entry-${locale}.png` });
    await sheet.getByRole("button", { name: l("Add food", "إضافة طعام"), exact: true }).click();
    await expect.poll(() => backend.tables.food_logs.length).toBe(1);
    expect(backend.tables.food_logs[0]!.calories).toBe(100);
    await page.getByRole("button", { name: l("Add food", "إضافة طعام"), exact: true }).click();
    await expect(
      page.getByRole("region", { name: l("Quick recent foods", "أطعمة حديثة سريعة") }),
    ).toContainText(l("100 kcal", "100 سعرة"));
    await page
      .getByRole("dialog")
      .getByRole("button", { name: l("Close", "إغلاق"), exact: true })
      .click();
    await page.goto("/rewards?section=shop");
    await page.getByLabel(l("Within my PV balance", "ضمن رصيدي من PV"), { exact: true }).check();
    await expect(
      page.getByText(l("Expensive reward", "مكافأة مرتفعة"), { exact: true }),
    ).toHaveCount(0);
    await page.getByLabel(l("Find a reward", "البحث عن مكافأة"), { exact: true }).fill("no-match");
    await expect(
      page.getByRole("button", {
        name: l("Clear reward filters", "مسح فلاتر المكافآت"),
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: l("Community", "المجتمع"), exact: true }).click();
    await page.getByRole("button", { name: l("Challenges", "التحديات"), exact: true }).click();
    await page
      .getByLabel(l("Challenge title", "عنوان التحدي"), { exact: true })
      .fill("Unfinished challenge");
    await page.getByRole("button", { name: l("Friends", "الأصدقاء"), exact: true }).click();
    await expect(
      page.getByLabel(l("Challenge title", "عنوان التحدي"), { exact: true }),
    ).toBeHidden();
    await page.goBack();
    await expect(
      page.getByLabel(l("Challenge title", "عنوان التحدي"), { exact: true }),
    ).toHaveValue("Unfinished challenge");
    await page.setViewportSize({ width: 320, height: 844 });
    await expectAlignedControls(page);
    await page.screenshot({ path: `artifacts/phase34-community-${locale}.png`, fullPage: true });
  });
}

test("Phase 3 meal copy reviews first and retries stable IDs after a lost native acknowledgement", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  backend.tables.food_logs = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      log_date: "2026-10-01",
      meal: "breakfast",
      name: "Source oats",
      calories: 400,
      protein_g: 20,
      carbs_g: 60,
      fat_g: 10,
    },
  ];
  let fail = true;
  const sent: string[][] = [];
  await context.route("**/rest/v1/food_logs**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const rows = route.request().postDataJSON() as Row[];
    sent.push(rows.map((row) => String(row.id)));
    for (const row of rows)
      if (!backend.tables.food_logs.some((saved) => saved.id === row.id))
        backend.tables.food_logs.push(row);
    return fail ? route.abort("failed") : route.fulfill({ json: rows });
  });
  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Copy a previous meal", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review meal copy", exact: true });
  await review.getByLabel("Source date", { exact: true }).fill("2026-10-01");
  await review.getByRole("button", { name: "Preview meal", exact: true }).click();
  await expect(review.getByText("Source oats · 400 kcal", { exact: true })).toBeVisible();
  expect(sent).toHaveLength(0);
  await review.getByLabel("Copy portion multiplier", { exact: true }).fill("0.5");
  await review.screenshot({ path: "artifacts/phase34-meal-copy.png" });
  await review.getByRole("button", { name: "Confirm meal copy", exact: true }).click();
  await expect(review.getByRole("button", { name: "Retry saved copy", exact: true })).toBeVisible();
  fail = false;
  await page.reload();
  const recovered = page.getByRole("dialog", { name: "Review meal copy", exact: true });
  await recovered.getByRole("button", { name: "Retry saved copy", exact: true }).click();
  await expect(recovered).toBeHidden();
  expect(sent.length).toBeGreaterThanOrEqual(2);
  expect(sent.every((ids) => JSON.stringify(ids) === JSON.stringify(sent[0]))).toBe(true);
  const copies = backend.tables.food_logs.filter((row) => row.log_date === day);
  expect(copies).toHaveLength(1);
  expect(copies[0]!.calories).toBe(200);
  expect(copies[0]!.id).not.toBe(backend.tables.food_logs[0]!.id);
});

test("Phase 3 copied meals remain atomic across offline reload and sync", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  backend.tables.food_logs = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      log_date: day,
      meal: "breakfast",
      name: "Cached meal",
      calories: 400,
      protein_g: 20,
      carbs_g: 60,
      fat_g: 10,
      revision: 1,
    },
  ];
  await page.goto("/nutrition");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect(page.getByText("Cached meal", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Copy a previous meal", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review meal copy", exact: true });
  await review.getByLabel("Source date", { exact: true }).fill(day);
  await review.getByRole("button", { name: "Preview meal", exact: true }).click();
  await review.getByLabel("Copy portion multiplier", { exact: true }).fill("0.5");
  await review.getByRole("button", { name: "Confirm meal copy", exact: true }).click();
  await expect(review).toBeHidden();
  await page.reload();
  await expect(page.locator("[data-stitch-nutrition-summary]")).toContainText("600");
  await expect(
    page.locator("[data-food-save-state]").filter({ hasText: "waiting to sync" }),
  ).toHaveCount(1);
  expect(backend.tables.food_logs).toHaveLength(1);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => backend.tables.food_logs.length, { timeout: 20000 }).toBe(2);
  expect(new Set(backend.tables.food_logs.map((row) => row.id)).size).toBe(2);
});

test("a stale nutrition editor cannot overwrite another tab's pending edit", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    id = crypto.randomUUID();
  await trainingFeatures(context, { offline: true });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  backend.tables.food_logs = [
    {
      id,
      member_id: userId,
      log_date: day,
      meal: "breakfast",
      name: "Oats",
      calories: 200,
      protein_g: 10,
      carbs_g: 30,
      fat_g: 5,
      revision: 1,
    },
  ];
  await page.goto("/nutrition");
  const other = await context.newPage();
  await other.goto("/nutrition");
  await expect(other.getByRole("button", { name: "Edit Oats", exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Edit Oats", exact: true }).click();
  await other.getByRole("button", { name: "Edit Oats", exact: true }).click();
  await page.getByLabel("Calories", { exact: true }).fill("400");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await other.getByLabel("Calories", { exact: true }).fill("500");
  await other.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText("another tab");
  await expect(other.getByLabel("Calories", { exact: true })).toHaveValue("500");
  expect(backend.tables.food_logs![0]!.calories).toBe(200);
});

for (const locale of ["en", "ar"] as const) {
  test(`Phase 3 Today and Nutrition preserve scheduled targets and offline fuel in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    await trainingFeatures(context, { scheduling: true, guidance: true, offline: true });
    const assignment = crypto.randomUUID(),
      version = crypto.randomUUID();
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
    backend.tables.program_assignments = [
      { id: assignment, member_id: userId, program_version_id: version, active: true },
    ];
    backend.tables.program_versions = [
      {
        id: version,
        name: "Foundation strength",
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
            name_en: "Frozen press",
            name_ar: "ضغط معتمد",
            muscle: "chest",
            equipment: "barbell",
            logging_mode: "weighted_reps",
            load_convention: "external_total",
          },
        ],
      },
    ];
    backend.tables.program_schedules = [
      { assignment_id: assignment, member_id: userId, mode: "rotation", start_date: day },
    ];
    backend.tables.session_occurrences = [
      {
        id: crypto.randomUUID(),
        assignment_id: assignment,
        member_id: userId,
        program_version_id: version,
        ordinal: 1,
        week: 1,
        day: 1,
        status: "scheduled",
        due_date: day,
      },
    ];
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    await page.goto("/today");
    const hero = page.locator("[data-stitch-today-session]");
    await expect(
      hero.getByRole("heading", { name: "Foundation strength", exact: true }),
    ).toBeVisible();
    await expect(hero).toContainText(l("Frozen press", "ضغط معتمد"));
    await expect(hero).toContainText("3 × 8–12");
    await expect(
      page.getByRole("link", { name: l("Start workout", "ابدأ التمرين"), exact: true }),
    ).toHaveCount(1);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expectAlignedControls(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `artifacts/phase3-today-${locale}.png`, fullPage: true });
    await page.goto("/nutrition");
    await expect(page.locator("[data-stitch-nutrition-summary]")).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.getByRole("button", { name: l("Add food", "إضافة طعام"), exact: true }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel(l("Calories", "السعرات"), { exact: true }).fill("450");
    await sheet.getByLabel(l("Protein", "البروتين"), { exact: true }).fill("35");
    await sheet.getByLabel(l("Carbs", "الكربوهيدرات"), { exact: true }).fill("40");
    await sheet.getByLabel(l("Fat", "الدهون"), { exact: true }).fill("12");
    await sheet
      .getByRole("navigation", { name: l("Choose meal", "اختيار الوجبة"), exact: true })
      .getByRole("button", { name: l("Lunch", "الغداء"), exact: true })
      .click();
    await expectAlignedControls(page);
    await sheet.screenshot({ path: `artifacts/phase3-food-sheet-${locale}.png` });
    // The legend is gone; the pending note shows only while a day waits to sync.
    await expect(page.locator("[data-nutrition-pending-note]")).toHaveCount(0);
    await sheet.getByRole("button", { name: l("Add food", "إضافة طعام"), exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator("[data-nutrition-pending-note]")).toContainText(
      l("Waiting to sync", "بانتظار المزامنة"),
    );
    await page.getByRole("button", { name: l("+750 ml", "+750 مل"), exact: true }).click();
    await expect(
      page.getByText(l("750 / 2500 ml", "750 / 2500 مل"), { exact: true }),
    ).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/phase3-nutrition-${locale}.png`, fullPage: true });
    await page.reload();
    await expect(
      page.getByText(l("750 / 2500 ml", "750 / 2500 مل"), { exact: true }),
    ).toBeVisible();
    await expect(page.locator("[data-stitch-meals]")).toContainText(l("450 kcal", "450 سعرة"));
    await page.goto("/today");
    await expect(
      page.getByText(l("450 / 2200 kcal", "450 / 2200 سعرة"), { exact: true }),
    ).toBeVisible();
    expect(backend.tables.food_logs).toHaveLength(0);
    expect(backend.tables.water_logs).toHaveLength(0);
  });
}

test("Today uses the same pending offline food and water totals as Nutrition", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  await page.goto("/today");
  await expect(page.getByText("0 / 2200 kcal", { exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/nutrition");
  await expect(page.getByText("0 / 2500 ml", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await page.getByLabel("Calories", { exact: true }).fill("500");
  await page.getByLabel("Protein", { exact: true }).fill("40");
  await page.getByRole("dialog").getByRole("button", { name: "Add food", exact: true }).click();
  await page.getByRole("button", { name: "+250 ml", exact: true }).click();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByText("500 / 2200 kcal", { exact: true })).toBeVisible();
  await expect(page.getByText("40 / 150 g", { exact: true })).toBeVisible();
  await expect(page.getByText("250 / 2500 ml", { exact: true })).toBeVisible();
  await page.screenshot({ path: "artifacts/today-actions-mobile.png" });
  expect(backend.tables.food_logs).toHaveLength(0);
  expect(backend.tables.water_logs).toHaveLength(0);
});

test("nutrition sheet preserves invalid drafts across methods and reads older dates online", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const backend = await fakeBackend(context);
  await trainingFeatures(context, { offline: true });
  backend.tables.food_logs = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      log_date: "2026-09-01",
      meal: "lunch",
      name: "Older meal",
      calories: 400,
      protein_g: 30,
      carbs_g: 20,
      fat_g: 10,
    },
  ];
  await page.goto("/nutrition?day=2026-09-01&entry=quick&meal=lunch");
  await page.getByLabel("Calories", { exact: true }).fill("oops");
  await page.getByRole("dialog").getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await page.getByRole("button", { name: "Quick macros", exact: true }).click();
  await expect(page.getByLabel("Calories", { exact: true })).toHaveValue("oops");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("listitem").getByText("Older meal", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Log date", { exact: true })).toHaveValue("2026-09-01");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.getByLabel("Calories", { exact: true })).toHaveValue("oops");
  expect(backend.tables.food_logs).toHaveLength(1);
  await page.getByRole("dialog").evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect
    .poll(() =>
      page.getByRole("dialog").evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.left >= -1 && box.right <= innerWidth + 1;
      }),
    )
    .toBe(true);
  await page.screenshot({ path: "artifacts/nutrition-entry-mobile.png" });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await page.getByRole("button", { name: "إضافة طعام", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("combobox", { name: "الوجبة", exact: true }),
  ).toHaveValue("lunch");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("تحقق من البيانات");
  await expect
    .poll(() =>
      page.getByRole("dialog").evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.left >= -1 && box.right <= innerWidth + 1;
      }),
    )
    .toBe(true);
  expect(await page.getByRole("dialog").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.screenshot({ path: "artifacts/nutrition-entry-ar-mobile.png" });
  await context.setOffline(true);
  await page.getByRole("dialog").locator('input[inputmode="numeric"]').fill("500");
  await page.getByRole("dialog").locator('button[type="submit"]').click();
  await expect(page.getByRole("listitem").getByText("Quick add", { exact: true })).toBeVisible();
  expect(backend.tables.food_logs).toHaveLength(1);
});

test("quick macros, reusable favorite, water feedback, roadmap and PNG export", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await page.getByLabel("Calories", { exact: true }).fill("500");
  await page.getByLabel("Protein", { exact: true }).fill("40");
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(page.getByRole("listitem").getByText("Quick add", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add food", exact: true }).click();
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await page.getByLabel("Favorite name").fill("Post-workout meal");
  await page.getByRole("button", { name: "Save selected meal", exact: true }).click();
  await page.getByRole("button", { name: "Add Post-workout meal", exact: true }).click();
  await expect.poll(() => backend.tables.food_logs.length).toBe(2);
  await page.getByRole("button", { name: "+250 ml", exact: true }).click();
  await expect(page.getByText("250 / 2500 ml", { exact: true })).toBeVisible();
  await page.goto("/rewards");
  await page.getByRole("button", { name: "Level 91 Locked", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Level 91 · Prime Legend", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Community", exact: true }).click();
  await page.getByRole("combobox", { name: "Leaderboard & activity by Pod" }).selectOption("pod");
  await expect(page.getByText("Coach Tarek", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Journey", exact: true }).click();
  await page.getByRole("button", { name: "Share achievement", exact: true }).click();
  await expect(page.getByRole("link", { name: "Download PNG", exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/achievement-card.png" });
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PNG", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("prime-vanguard-achievement.png");
});

test("motion feedback follows persisted nutrition changes and respects reduced motion", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const id = crypto.randomUUID();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  backend.tables.food_logs = [
    {
      id,
      member_id: userId,
      log_date: day,
      meal: "breakfast",
      name: "Oats",
      calories: 200,
      protein_g: 10,
      carbs_g: 30,
      fat_g: 5,
      revision: 1,
    },
  ];
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const original = Element.prototype.animate;
    Object.defineProperty(window, "recordFlashes", { value: [], configurable: true });
    Element.prototype.animate = function (...args) {
      if (this.hasAttribute("data-feedback-record")) {
        (window as unknown as { recordFlashes: string[] }).recordFlashes.push(
          this.getAttribute("data-feedback-record")!,
        );
      }
      return original.apply(this, args);
    };
  });
  const flashes = () =>
    page.evaluate(() => (window as unknown as { recordFlashes: string[] }).recordFlashes);
  await page.goto("/nutrition");
  await expect(page.locator("[data-food-save-state]")).toHaveText("Synced");
  expect(await flashes()).toEqual([]);
  await page.getByRole("button", { name: "Edit Oats", exact: true }).click();
  await page.getByLabel("Calories", { exact: true }).fill("bad");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(backend.tables.food_logs![0]!.calories).toBe(200);
  expect(await flashes()).toEqual([]);
  await page.getByLabel("Calories", { exact: true }).fill("350");
  expect(await flashes()).toEqual([]);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect.poll(flashes).toContain(id);
  expect(backend.tables.food_logs![0]!.calories).toBe(350);
  const count = (await flashes()).length;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() =>
      page
        .locator(`[data-feedback-record="${id}"]`)
        .evaluate((node) => node.getAnimations().length),
    )
    .toBe(0);
  await page.getByRole("button", { name: "Edit Oats", exact: true }).click();
  await page.getByLabel("Calories", { exact: true }).fill("400");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect.poll(() => backend.tables.food_logs![0]!.calories).toBe(400);
  expect((await flashes()).length).toBe(count);
  await page.reload();
  await expect(page.locator("[data-food-save-state]")).toHaveText("Synced");
  expect(await flashes()).toEqual([]);
});
