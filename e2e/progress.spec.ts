import { test, expect, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { userId, exerciseId, user, fakeBackend } from "./support/fake-backend";
import { trainingFeatures } from "./support/helpers";

for (const locale of ["en", "ar"] as const) {
  test(`progress loading placeholder resolves to real metrics in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    await context.route("**/rest/v1/workout_sessions**", async (route) => {
      if (route.request().method() === "HEAD") await delayed;
      await route.fallback();
    });
    try {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/progress", { waitUntil: "domcontentloaded" });
      const message = locale === "ar" ? "جارٍ تحميل الملخص…" : "Loading progress summary…";
      const loading = page.getByRole("status").filter({ hasText: message });
      await expect(loading).toBeVisible();
      await expect(loading.locator('[aria-hidden="true"] > div')).toHaveCount(3);
      await expect(page.locator("[data-stitch-progress-metrics]")).toHaveCount(0);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      release();
      await expect(loading).toHaveCount(0);
      await expect(page.locator("[data-stitch-progress-metrics]")).toBeVisible();
    } finally {
      release();
    }
  });

  test(`shared switcher motion follows resize, scrolling and keyboard selection in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    await trainingFeatures(context, { guidance: true });
    const aligned = async (group: Locator, selected: Locator) => {
      const indicator = group.locator(":scope > [data-section-slider]");
      await expect(indicator).toHaveAttribute("data-ready", "true");
      await expect
        .poll(async () => {
          const a = await indicator.boundingBox(),
            b = await selected.boundingBox();
          if (!a || !b) return Infinity;
          return Math.max(
            Math.abs(a.x - b.x),
            Math.abs(a.y - b.y),
            Math.abs(a.width - b.width),
            Math.abs(a.height - b.height),
          );
        })
        .toBeLessThanOrEqual(1);
    };
    await page.goto("/profile");
    const profile = page.getByRole("navigation", {
      name: locale === "ar" ? "أقسام الملف" : "Profile sections",
      exact: true,
    });
    const privacy = profile.getByRole("button").last();
    await privacy.click();
    for (const width of [320, 1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await aligned(profile, privacy);
    }
    // CSS text zoom is not native browser zoom, but catches layout-vs-screen pixel mistakes.
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const zoom of [1.5, 2]) {
      await profile.evaluate((node, value) => {
        node.style.zoom = String(value);
      }, zoom);
      await privacy.click();
      await aligned(profile, privacy);
      await profile.getByRole("button").first().click();
      await aligned(profile, profile.getByRole("button").first());
    }
    await profile.evaluate((node) => {
      node.style.zoom = "1";
    });
    await profile.getByRole("button").nth(2).click();
    const sound = page.getByRole("switch", {
      name: locale === "ar" ? "صوت تسجيل الماء" : "Water logging sound",
      exact: true,
    });
    await sound.focus();
    await page.keyboard.press("Space");
    await expect(sound).toHaveAttribute("aria-checked", "true");
    // The checked thumb must remain inside its track in both layout directions.
    await expect
      .poll(async () => {
        const track = (await sound.boundingBox())!,
          thumb = (await sound.locator(":scope > span").boundingBox())!;
        return thumb.x >= track.x && thumb.x + thumb.width <= track.x + track.width;
      })
      .toBe(true);
    await page.goto("/nutrition?entry=quick&meal=lunch");
    const methods = page.getByRole("navigation", {
      name: locale === "ar" ? "طرق إضافة الطعام" : "Food entry methods",
      exact: true,
    });
    const method = methods.getByRole("button").last();
    await method.focus();
    await page.keyboard.press("Enter");
    await expect(method).toHaveAttribute("aria-pressed", "true");
    await aligned(methods, method);
    // Scroll the strip without changing the selected method or shifting its indicator.
    await methods.evaluate((node) => {
      node.scrollLeft = 0;
    });
    await aligned(methods, method);
    const meals = page.getByRole("navigation", {
      name: locale === "ar" ? "اختيار الوجبة" : "Choose meal",
      exact: true,
    });
    const meal = meals.getByRole("button").last();
    await meal.click();
    await aligned(meals, meal);
    await page.goto("/train");
    await page
      .getByRole("button", {
        name: locale === "ar" ? "ابدأ التمرين" : "Start workout",
        exact: true,
      })
      .click();
    const tabs = page.getByRole("tablist", {
      name: locale === "ar" ? "تفاصيل التمرين" : "Exercise details",
      exact: true,
    });
    const first = tabs.getByRole("tab").first(),
      last = tabs.getByRole("tab").last();
    await first.focus();
    await page.keyboard.press("End");
    await expect(last).toBeFocused();
    await expect(last).toHaveAttribute("aria-selected", "true");
    await aligned(tabs, last);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.keyboard.press("Home");
    await expect(first).toBeFocused();
    await aligned(tabs, first);
    await expect(tabs.locator("[data-section-slider]")).toHaveCSS("transition-property", "none");
    if (process.env["PW_UI_SCREENSHOTS"])
      await tabs.screenshot({
        path: `artifacts/switcher-tabs-${locale}.png`,
        animations: "disabled",
      });
  });
}

test("measurement sheets retain dates and drafts and reconcile a lost native acknowledgement", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    day = "2026-10-20";
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/progress?section=body");
  await expect(page.getByLabel("Weight kg", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await page.getByLabel("Measurement date · Cairo", { exact: true }).fill(day);
  await page.getByLabel("Weight kg", { exact: true }).fill("81.5");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Photos", exact: true }).click();
  await page.goBack();
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await expect(page.getByLabel("Weight kg", { exact: true })).toHaveValue("81.5");
  await expect(page.getByLabel("Measurement date · Cairo", { exact: true })).toHaveValue(day);
  backend.loseBodyResponse();
  await page.getByRole("button", { name: "Save measurement", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Weight kg", { exact: true })).toHaveValue("81.5");
  await page.getByRole("button", { name: "Save measurement", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(backend.tables.body_measurements).toHaveLength(1);
  expect(backend.tables.body_measurements[0]).toMatchObject({ measured_on: day, weight_kg: 81.5 });
  await expect(
    page.getByRole("region", { name: "Measurement history", exact: true }),
  ).toContainText(day);
  await page.getByRole("button", { name: "Add measurements", exact: true }).click();
  await page.getByLabel("Weight kg", { exact: true }).fill("82");
  const preferences = await context.newPage();
  await preferences.goto("/profile?section=preferences");
  await expect(preferences.getByLabel("Display name", { exact: true })).toHaveValue("Test Athlete");
  await preferences.getByLabel("Units", { exact: true }).selectOption("imperial");
  await preferences.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => backend.tables.profiles[0]!.units).toBe("imperial");
  await expect(preferences.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator("th").filter({ hasText: "Weight (lb)" })).toHaveCount(1);
  await expect(page.getByLabel("Weight kg", { exact: true })).toHaveValue("82");
  await preferences.close();
  if (process.env["PW_UI_SCREENSHOTS"]) {
    await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({
      path: "artifacts/measurement-sheet-mobile.png",
      animations: "disabled",
    });
  }
});

test("strength metrics separate load conventions and show imported source sets", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context),
    native = crypto.randomUUID(),
    imported = crypto.randomUUID(),
    when = new Date().toISOString();
  backend.tables.workout_sessions = [
    {
      id: native,
      member_id: userId,
      title: "Total-load day",
      started_at: when,
      finished_at: when,
      origin: "native",
    },
    {
      id: imported,
      member_id: userId,
      title: "Imported dumbbells",
      started_at: when,
      finished_at: when,
      activity_date: "2026-10-20",
      origin: "import",
    },
  ];
  backend.tables.set_logs = [
    {
      id: crypto.randomUUID(),
      member_id: userId,
      session_id: native,
      exercise_id: exerciseId,
      reps: 5,
      weight_kg: 100,
      load_convention: "external_total",
      logging_mode: "weighted_reps",
      set_role: "working",
      side: "bilateral",
      created_at: when,
    },
    {
      id: crypto.randomUUID(),
      member_id: userId,
      session_id: imported,
      exercise_id: exerciseId,
      reps: 8,
      weight_kg: 30,
      load_convention: "per_hand",
      logging_mode: "weighted_reps",
      set_role: "working",
      side: "bilateral",
      created_at: when,
    },
  ];
  await page.goto("/progress?section=strength");
  await page.getByText("More strength filters", { exact: true }).click();
  await page.getByLabel("Record load convention", { exact: true }).selectOption("external_total");
  await expect(page.getByText("100 kg × 5", { exact: true })).toBeVisible();
  await page.getByLabel("Record load convention", { exact: true }).selectOption("per_hand");
  await expect(page.getByText("30 kg × 8", { exact: true })).toBeVisible();
  await expect(page.getByText("100 kg × 5", { exact: true })).toHaveCount(0);
  const exerciseSearch = page.getByLabel("Search strength exercises", { exact: true });
  await exerciseSearch.fill("No matching exercise");
  await expect(exerciseSearch).toBeFocused();
  await exerciseSearch.pressSequentially(" still typing");
  await expect(exerciseSearch).toHaveValue("No matching exercise still typing");
  await exerciseSearch.fill("");
  await page.getByText("Review source sets (2)", { exact: true }).click();
  await expect(page.getByText("Imported · no rewards", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Imported dumbbells", exact: true })).toHaveAttribute(
    "href",
    new RegExp(`session=${imported}`),
  );
  if (process.env["PW_UI_SCREENSHOTS"])
    await page.screenshot({ path: "artifacts/strength-evidence-mobile.png" });
});

test("history filters use Cairo dates and URL state survives refresh, Back and linked workouts", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const todayId = crypto.randomUUID(),
    oldId = crypto.randomUUID(),
    importId = crypto.randomUUID();
  backend.tables.workout_sessions = [
    {
      id: todayId,
      member_id: userId,
      title: "Leg%_Day",
      started_at: "2026-10-29T22:15:00Z",
      finished_at: "2026-10-29T23:15:00Z",
      origin: "native",
      activity_date: null,
    },
    {
      id: oldId,
      member_id: userId,
      title: "Previous Cairo day",
      started_at: "2026-10-29T21:15:00Z",
      finished_at: "2026-10-29T21:45:00Z",
      origin: "native",
      activity_date: null,
    },
    {
      id: importId,
      member_id: userId,
      title: "Imported record",
      started_at: "2026-10-27T00:00:00Z",
      finished_at: "2026-10-27T00:00:00Z",
      activity_date: "2026-10-30",
      time_precision: "date",
      origin: "import",
    },
  ];
  await page.goto("/train?section=history");
  await page.getByRole("button", { name: "Filter by Workout or Date", exact: true }).click();
  await page.getByLabel("From date", { exact: true }).fill("2026-10-30");
  await page.getByLabel("To date", { exact: true }).fill("2026-10-30");
  await page.getByRole("button", { name: "Apply filters", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "View workout details: Leg%_Day", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "View workout details: Imported record", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "View workout details: Previous Cairo day", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Search workout titles").fill("Leg%_Day");
  await page.getByRole("button", { name: "Apply filters", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "View workout details: Imported record", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "View workout details: Leg%_Day", exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("session")).toBe(todayId);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "View workout details: Leg%_Day", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "My program", exact: true }).click();
  await page.goBack();
  await expect(page.getByLabel("Search workout titles")).toHaveValue("Leg%_Day");
  await page.goto(`/train?section=history&page=9&session=${oldId}`);
  await expect(
    page.getByText("Linked workout outside this page's results", { exact: true }),
  ).toBeVisible();
  await page.goto(`/train?section=history&session=${crypto.randomUUID()}`);
  await expect(page.getByRole("alert")).toContainText("can't open this workout");
});

test("photo deletion retains a retry entry through failure and reload", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.progress_photos = [
    {
      id: "00000000-0000-4000-8000-000000000094",
      member_id: userId,
      path: `${userId}/photo.gif`,
      pose: "front",
      taken_on: "2026-10-01",
    },
  ];
  let fail = true;
  const order: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "DELETE" && request.url().includes("/rest/v1/progress_photos"))
      order.push("metadata");
  });
  await context.route("**/storage/v1/object/progress-photos", async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    order.push("file");
    if (fail) {
      fail = false;
      await route.fulfill({ status: 503, json: { message: "Storage unavailable" } });
    } else await route.fulfill({ json: [] });
  });
  await page.goto("/progress?section=photos");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Deletion is incomplete" })).toBeVisible();
  expect(backend.tables.progress_photos).toHaveLength(1);
  expect(backend.tables.photo_deletion_queue).toHaveLength(1);
  expect(order).toEqual(["file"]);
  await page.reload();
  await page.getByRole("button", { name: "Retry removal", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry removal", exact: true })).toHaveCount(0);
  expect(backend.tables.progress_photos).toHaveLength(0);
  expect(backend.tables.photo_deletion_queue).toHaveLength(0);
  expect(order).toEqual(["file", "file", "metadata"]);
});

for (const locale of ["en", "ar"] as const) {
  test(`Phase 3 photo controls crop locally and retry confirmed uploads in ${locale}`, async ({
    page,
    context,
  }) => {
    const backend = await fakeBackend(context, locale);
    const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
    const sent: Buffer[] = [];
    const existingPhotoCount = backend.tables.progress_photos!.length;
    let fail = true;
    await context.route("**/storage/v1/object/progress-photos/**", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      sent.push(route.request().postDataBuffer()!);
      await route.fulfill(
        fail
          ? { status: 503, json: { message: "Upload unavailable" } }
          : { json: { Id: "file-id", Key: "progress-photos/avatar.jpg" } },
      );
    });
    await page.goto("/profile");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByLabel(l("Take profile photo", "التقاط صورة الملف الشخصي"), { exact: true }),
    ).toHaveAttribute("capture", "user");
    const source = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 400;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#ff0000";
      context.fillRect(0, 0, 400, 400);
      context.fillStyle = "#0000ff";
      context.fillRect(400, 0, 400, 400);
      return canvas.toDataURL("image/png").split(",")[1]!;
    });
    const photo = {
      name: "synthetic-portrait.png",
      mimeType: "image/png",
      buffer: Buffer.from(source, "base64"),
    };
    await page.locator("[data-profile-activity] summary").click();
    const input = page.getByLabel(l("Choose profile photo", "اختر صورة الملف الشخصي"), {
      exact: true,
    });
    await input.setInputFiles(photo);
    const dialog = page.getByRole("dialog", {
      name: l("Crop profile photo", "قص صورة الملف الشخصي"),
      exact: true,
    });
    await expect(dialog.locator("[data-avatar-crop-preview]")).toBeVisible();
    expect(sent).toHaveLength(0);
    const preview = dialog.locator("[data-avatar-crop-preview]");
    const box = (await preview.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2);
    await page.mouse.up();
    await expect
      .poll(async () =>
        Number(
          await dialog
            .getByLabel(l("Horizontal framing", "الإطار الأفقي"), { exact: true })
            .inputValue(),
        ),
      )
      .toBeLessThan(50);
    await dialog
      .getByRole("button", { name: l("Reset crop", "إعادة ضبط القص"), exact: true })
      .click();
    await expect(
      dialog.getByLabel(l("Horizontal framing", "الإطار الأفقي"), { exact: true }),
    ).toHaveValue("50");
    await preview.scrollIntoViewIfNeeded();
    const touchBox = (await preview.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const centerX = touchBox.x + touchBox.width / 2,
      centerY = touchBox.y + touchBox.height / 2;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: centerX - 30, y: centerY, id: 1 },
        { x: centerX + 30, y: centerY, id: 2 },
      ],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { x: centerX - 60, y: centerY, id: 1 },
        { x: centerX + 60, y: centerY, id: 2 },
      ],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect
      .poll(async () =>
        Number(await dialog.getByLabel(l("Zoom", "التكبير"), { exact: true }).inputValue()),
      )
      .toBeGreaterThan(1.5);
    await cdp.detach();
    await dialog
      .getByRole("button", { name: l("Reset crop", "إعادة ضبط القص"), exact: true })
      .click();
    await dialog.getByRole("button", { name: l("Cancel", "إلغاء"), exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(sent).toHaveLength(0);
    await input.setInputFiles(photo);
    await expect(dialog.locator("[data-avatar-crop-preview]")).toBeVisible();
    await dialog.getByLabel(l("Zoom", "التكبير"), { exact: true }).focus();
    await page.keyboard.press("Home");
    for (let step = 0; step < 20; step++) await page.keyboard.press("ArrowRight");
    await expect(dialog.getByLabel(l("Zoom", "التكبير"), { exact: true })).toHaveValue("2");
    await dialog.getByLabel(l("Horizontal framing", "الإطار الأفقي"), { exact: true }).focus();
    await page.keyboard.press("End");
    await dialog.screenshot({ path: `artifacts/phase3-avatar-crop-${locale}.png` });
    expect(sent).toHaveLength(0);
    await dialog
      .getByRole("button", { name: l("Use photo & upload", "استخدام الصورة ورفعها"), exact: true })
      .click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByLabel(l("Zoom", "التكبير"), { exact: true })).toHaveValue("2");
    expect(sent).toHaveLength(1);
    fail = false;
    await dialog
      .getByRole("button", { name: l("Use photo & upload", "استخدام الصورة ورفعها"), exact: true })
      .click();
    await expect(dialog).toBeHidden();
    expect(sent).toHaveLength(2);
    const body = sent[1]!;
    const start = body.indexOf(Buffer.from([255, 216])),
      end = body.lastIndexOf(Buffer.from([255, 217])) + 2;
    expect(start).toBeGreaterThanOrEqual(0);
    const result = await page.evaluate(
      async (bytes) => {
        const image = await createImageBitmap(
          new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }),
        );
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        const pixel = [...context.getImageData(256, 256, 1, 1).data];
        const result = { width: image.width, height: image.height, pixel };
        image.close();
        return result;
      },
      [...body.subarray(start, end)],
    );
    expect(result.width).toBe(512);
    expect(result.height).toBe(512);
    expect(result.pixel[0]).toBeLessThan(30);
    expect(result.pixel[2]).toBeGreaterThan(200);
    expect(String(backend.tables.profiles![0]!.avatar_url)).toContain(`${userId}/avatar-`);
    await page.goto("/progress?section=photos");
    const camera = page.getByLabel(l("Take progress photo", "التقاط صورة التقدم"), { exact: true });
    await expect(camera).toHaveAttribute("capture", "environment");
    await camera.setInputFiles(photo);
    await expect.poll(() => sent.length).toBe(3);
    await expect.poll(() => backend.tables.progress_photos!.length).toBe(existingPhotoCount + 1);
  });
}

test("new progress uploads normalize to JPEG and retain a cleanup reference on failure", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.progress_photos = [];
  const sent: Buffer[] = [];
  let fail = false;
  await context.route("**/storage/v1/object/progress-photos/**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    expect(backend.tables.progress_photos.length).toBeGreaterThan(0);
    sent.push(route.request().postDataBuffer()!);
    await route.fulfill(
      fail
        ? { status: 503, json: { message: "Upload unavailable" } }
        : { json: { Id: "file-id", Key: "progress-photos/photo.jpg" } },
    );
  });
  await page.goto("/progress?section=photos");
  await page.getByLabel("Choose progress photo").setInputFiles({
    name: "source.png",
    mimeType: "image/png",
    buffer: readFileSync("src/assets/logo.png"),
  });
  await expect.poll(() => sent.length).toBe(1);
  await expect(page.getByRole("button", { name: "Add photo", exact: true })).toBeEnabled();
  expect(sent[0]!.includes(Buffer.from([255, 216, 255]))).toBe(true);
  expect(String(backend.tables.progress_photos[0]!.path)).toMatch(/\.jpg$/);
  fail = true;
  await page.getByLabel("Choose progress photo").setInputFiles({
    name: "source.png",
    mimeType: "image/png",
    buffer: readFileSync("src/assets/logo.png"),
  });
  await expect(
    page.getByRole("alert").filter({ hasText: "Upload was not confirmed" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry removal", exact: true })).toBeVisible();
  expect(backend.tables.progress_photos).toHaveLength(2);
  expect(backend.tables.photo_deletion_queue).toHaveLength(1);
});

test("older photos page independently and comparison pins photos across history pages", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const photos = Array.from({ length: 50 }, (_, i) => ({
    id: crypto.randomUUID(),
    member_id: userId,
    pose: "front",
    taken_on: new Date(Date.UTC(2026, 9, 28 - i)).toISOString().slice(0, 10),
    created_at: new Date(Date.UTC(2026, 9, 28 - i, 12)).toISOString(),
    path: `${userId}/history-${i}.jpg`,
  }));
  backend.tables.progress_photos = photos;
  const batches: string[][] = [];
  await context.route("**/storage/v1/**", async (route) => {
    if (route.request().method() === "POST") {
      const paths = route.request().postDataJSON().paths as string[];
      batches.push(paths);
      await route.fulfill({
        json: paths.map((path) => ({
          path,
          signedURL: `/object/sign/progress-photos/${path}?token=test`,
        })),
      });
    } else
      await route.fulfill({
        contentType: "image/gif",
        body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"),
      });
  });
  await page.goto("/progress?section=photos");
  await page.getByRole("button", { name: "Slider overlay", exact: true }).click();
  await expect(page.getByRole("slider")).toBeVisible();
  expect(batches.every((b) => b.length <= 30)).toBe(true);
  expect(batches.flat()).not.toContain(photos[30]!.path);
  await page
    .getByRole("navigation", { name: "Photo history pages", exact: true })
    .getByRole("button", { name: "Older photos", exact: true })
    .click();
  await expect(page.getByAltText(`Front ${photos[49]!.taken_on}`, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Older comparison photos", exact: true }).click();
  await page.getByLabel("Before photo", { exact: true }).selectOption(photos[49]!.id);
  await expect(page.getByAltText(`Before: ${photos[49]!.taken_on}`, { exact: true })).toBeVisible();
  await expect(page.getByAltText(`After: ${photos[0]!.taken_on}`, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Newer comparison photos", exact: true }).click();
  await expect(page.getByLabel("Before photo", { exact: true })).toHaveValue(photos[49]!.id);
  await page.locator("[data-photo-comparison-filters] summary").click();
  await page.getByLabel("Photos through", { exact: true }).fill("2026-09-30");
  await expect(page.getByLabel("Before photo", { exact: true })).toHaveValue(photos[49]!.id);
});

test("photo query failures show persistent retry controls instead of an empty gallery", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  let fail = true;
  await context.route("**/rest/v1/progress_photos*", (route) =>
    fail
      ? route.fulfill({ status: 503, json: { message: "Photo query unavailable" } })
      : route.fallback(),
  );
  await page.goto("/progress?section=photos");
  await expect(
    page.getByRole("alert").filter({ hasText: "Photos could not be loaded." }),
  ).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "Photo history could not be loaded." }),
  ).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await page.getByRole("button", { name: "Retry photo history", exact: true }).click();
  await page.getByRole("button", { name: "Slider overlay", exact: true }).click();
  await expect(page.getByRole("slider")).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "Photos could not be loaded." }),
  ).toHaveCount(0);
});

test("muscle volume lists trained muscles first, then untrained ones once", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const now = new Date().toISOString();
  const sessionId = "00000000-0000-4000-8000-000000073000";
  backend.tables.workout_sessions = [
    {
      id: sessionId,
      member_id: userId,
      title: "Push",
      origin: "native",
      started_at: now,
      finished_at: now,
    },
  ];
  backend.tables.set_logs = [1, 2, 3].map((set_number) => ({
    id: crypto.randomUUID(),
    member_id: userId,
    session_id: sessionId,
    exercise_id: exerciseId,
    set_number,
    reps: 8,
    weight_kg: 60,
    set_role: "working",
    side: "bilateral",
    logging_mode: "weighted_reps",
    load_convention: "external_total",
    created_at: now,
    workout_sessions: { finished_at: now },
  }));
  const muscle = String(backend.tables.exercises!.find((e) => e.id === exerciseId)!.muscle);
  await page.goto("/progress");
  const items = page.locator("[data-muscle-controls] > li");
  await expect(items.first()).toContainText("3 sets");
  await expect(items.first()).toContainText(new RegExp(muscle, "i"));
  await expect(items.nth(1)).toHaveText("Not trained this week");
  await expect(page.getByText("Not trained this week", { exact: true })).toHaveCount(1);
  await items.nth(2).getByRole("button").click();
  await expect(items.nth(2).getByRole("button")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-stitch-muscle-volume] [aria-live]")).toContainText("0 sets");
});

for (const locale of ["en", "ar"] as const) {
  test(`measurement cards distinguish loading failure and empty history in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    await trainingFeatures(context, { offline: false });
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = true;
    await context.route("**/rest/v1/body_measurements**", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await delayed;
      if (fail) await route.fulfill({ status: 400, json: { message: "Synthetic read failure" } });
      else await route.fallback();
    });
    try {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/progress?section=body", { waitUntil: "domcontentloaded" });
      const body = page.locator("[data-stitch-body-workspace]");
      await expect(
        body
          .getByRole("status")
          .filter({ hasText: locale === "ar" ? "جارٍ تحميل القياسات…" : "Loading measurements…" }),
      ).toBeVisible();
      await expect(body.locator("[data-stitch-body-metrics]")).toHaveCount(0);
      release();
      const retry = body.getByRole("button", {
        name: locale === "ar" ? "إعادة تحميل القياسات" : "Retry measurements",
      });
      await expect(retry).toBeVisible({ timeout: 15000 });
      await expect(
        body.getByText(
          locale === "ar" ? "غير متاح في السجل المحمّل" : "Not available in loaded history",
        ),
      ).toHaveCount(3);
      await expect(
        body.getByText(locale === "ar" ? "لم يُسجّل" : "Not recorded", { exact: true }),
      ).toHaveCount(0);
      fail = false;
      await retry.click();
      await expect(
        body.getByText(locale === "ar" ? "لم يُسجّل" : "Not recorded", { exact: true }),
      ).toHaveCount(3);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    } finally {
      release();
    }
  });

  test(`muscle volume retries failed reads and retains the selected view in ${locale}`, async ({
    page,
    context,
  }) => {
    await fakeBackend(context, locale);
    let fail = true;
    await context.route("**/rest/v1/set_logs**", async (route) => {
      const select = new URL(route.request().url()).searchParams.get("select") ?? "";
      if (
        fail &&
        route.request().method() === "GET" &&
        select.includes("workout_exercises(snapshot)")
      )
        await route.fulfill({ status: 400, json: { message: "Synthetic read failure" } });
      else await route.fallback();
    });
    await page.goto("/progress");
    const volume = page.locator("[data-stitch-muscle-volume]");
    const retry = volume.getByRole("button", {
      name: locale === "ar" ? "إعادة تحميل حجم التدريب" : "Retry weekly volume",
    });
    await expect(retry).toBeVisible({ timeout: 15000 });
    await expect(volume.locator("[data-muscle-controls]")).toHaveCount(0);
    fail = false;
    await retry.click();
    const back = volume.getByRole("button", { name: locale === "ar" ? /^الظهر/ : /^Back/ });
    await back.click();
    await expect(back).toHaveAttribute("aria-pressed", "true");
    fail = true;
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect(volume.getByRole("alert")).toContainText(
      locale === "ar" ? "آخر النتائج" : "last loaded results",
      { timeout: 15000 },
    );
    await expect(back).toHaveAttribute("aria-pressed", "true");
    fail = false;
    await retry.click();
    await expect(volume.getByRole("alert")).toHaveCount(0);
    await expect(back).toHaveAttribute("aria-pressed", "true");
  });
}

test("photo comparison has keyboard slider and mobile layouts fit in both languages", async ({
  page,
  context,
}) => {
  await fakeBackend(context);
  // Supply private photo URLs without contacting real storage.
  await context.route("**/storage/v1/object/public/**", async (route) => {
    await route.fulfill({ path: "public/icon-512.png", contentType: "image/png" });
  });
  await page.goto("/progress?section=photos");
  await page.getByRole("button", { name: "Slider overlay", exact: true }).click();
  await page.getByLabel("Drag to reveal · Before / After").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByLabel("Drag to reveal · Before / After")).toHaveValue("51");
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This week's muscle volume" })).toBeVisible();
  const muscleVolume = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "This week's muscle volume", exact: true }) });
  await expect(muscleVolume.getByText("Front view", { exact: true })).toBeVisible();
  await expect(muscleVolume.getByText("Back view", { exact: true })).toBeVisible();
  await muscleVolume.locator('svg path[id="quadriceps"]').first().click();
  await expect(muscleVolume.getByRole("button", { name: /^Quads/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await muscleVolume.getByRole("button", { name: /^Chest/ }).focus();
  await page.keyboard.press("Enter");
  await expect(muscleVolume.getByRole("button", { name: /^Chest/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "artifacts/muscle-diagram-en.png", fullPage: true });
  await page.getByRole("button", { name: "Photos", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/progress-mobile.png", fullPage: true });
  await page.evaluate(() => localStorage.setItem("pf-locale", "ar"));
  // Avoid overriding the test's initial language on reload.
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: "ملخص", exact: true }).click();
  const front = page.getByText("الواجهة الأمامية", { exact: true });
  const back = page.getByText("الواجهة الخلفية", { exact: true });
  await expect(front).toBeVisible();
  await expect(back).toBeVisible();
  expect((await front.boundingBox())!.x).toBeLessThan((await back.boundingBox())!.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "artifacts/muscle-diagram-ar.png", fullPage: true });
});

test("complete progress includes the PR after the first thousand sets", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  const completed = crypto.randomUUID(),
    unfinished = crypto.randomUUID();
  backend.tables.workout_sessions = [
    {
      id: completed,
      member_id: userId,
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
    },
    { id: unfinished, member_id: userId, started_at: new Date().toISOString(), finished_at: null },
  ];
  backend.tables.set_logs = Array.from({ length: 1105 }, (_, i) => ({
    id: crypto.randomUUID(),
    member_id: userId,
    exercise_id: exerciseId,
    session_id: completed,
    reps: 5,
    weight_kg: i === 1104 ? 150 : 80,
    created_at: new Date(2026, 0, 1, 0, i).toISOString(),
  }));
  backend.tables.set_logs.push({
    id: crypto.randomUUID(),
    member_id: userId,
    session_id: unfinished,
    exercise_id: exerciseId,
    reps: 1,
    weight_kg: 999,
    created_at: new Date().toISOString(),
  });
  await page.goto("/progress");
  // Assert the real metric value with its current accessible card and number format.
  await expect(
    page
      .locator("[data-stitch-progress-metrics] > div")
      .filter({ hasText: "Sets logged" })
      .getByRole("definition")
      .first(),
  ).toHaveText("1,105");
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  await expect(page.getByText("150 kg \u00d7 5", { exact: true })).toBeVisible();
});

test("streak includes more than sixty days", async ({ page, context }) => {
  const backend = await fakeBackend(context);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const start = Date.parse(`${today}T12:00:00Z`);
  backend.tables.member_activity_days = Array.from({ length: 90 }, (_, i) => ({
    member_id: userId,
    activity_date: new Date(start - i * 86400000).toISOString().slice(0, 10),
  }));
  await page.goto("/today");
  // The redesigned streak presents its count and label as one heading.
  await expect(page.getByRole("heading", { name: "90-day streak", exact: true })).toBeVisible();
});
