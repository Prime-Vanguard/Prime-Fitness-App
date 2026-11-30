import { test, expect } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";
import { userId, fakeBackend } from "./support/fake-backend";
import { seedAdminPods, seedPvReviews, trainingFeatures } from "./support/helpers";

// Phase 5 fixtures use synthetic accounts; captures must never contain real member data.
test("Stitch controlled reference captures", async ({ browser }) => {
  test.skip(!process.env["PW_STITCH_COMPARE"], "Opt-in visual review; no production records.");
  test.setTimeout(120000);
  const requestedStage = process.env["PW_STITCH_STAGE"];
  const stage =
    requestedStage === "after" ||
    requestedStage === "member-baseline" ||
    requestedStage === "review-baseline" ||
    requestedStage === "daily-baseline" ||
    requestedStage === "progress-baseline" ||
    requestedStage === "training-baseline" ||
    requestedStage === "conditioning-baseline" ||
    requestedStage === "picker-calibration-baseline"
      ? requestedStage
      : "before";
  const cases = [
    {
      key: "training-complete",
      reference: "workout_complete_prime_fitness",
      route: "/train?section=program",
      width: 387,
      height: 1422,
      scale: 1.125,
      baselineStage: "conditioning-baseline",
      calibration:
        "1.125 export scale inferred from the 72 px header / h-16 (64 CSS px) and about 50 px Finish button / h-11 (44 CSS px). Rounded CSS frame. Five frozen exercise slots with completed working sets, accepted through the normal finish path. The baseline starts after the completion feature was implemented. Source-only PRs, heart rate, rank transition and proof-card export are not fabricated; the application currently returns to Train with a completion panel.",
    },
    {
      key: "training-cardio",
      reference: "cardio_hiit_prime_fitness",
      route: "/train?section=cardio",
      width: 372,
      height: 1067,
      scale: 1.5,
      rasterHeightTolerance: 1,
      baselineStage: "conditioning-baseline",
      calibration:
        "1.5 export scale inferred from 54 px activity chips / h-9 (36 CSS px), 96 px header / h-16 and the w-52 ring. Rounded height produces one extra raster pixel. Running first round, 45 s work / 15 s rest, 12 rounds, no preparation; 45 recorded recent minutes. Actual duration is 11:45, not the mockup's inconsistent 24:00. Running controls replace the source's Start action; no heart-rate zones or weekly targets are invented.",
    },
    {
      key: "training-active",
      reference: "active_workout_prime_fitness_1",
      route: "/train?section=program",
      width: 390,
      height: 1298,
      scale: 1,
      baselineStage: "training-baseline",
      calibration:
        "Native phone frame. Five frozen exercise slots, one completed 85 kg × 10 set and an editable 90 kg × 8 next set. Static catalogue fallback; source demonstration and coaching notes are unavailable.",
    },
    {
      key: "training-picker",
      reference: "add_exercise_prime_fitness",
      route: "/train",
      width: 392,
      height: 1067,
      scale: 1.5,
      rasterHeightTolerance: 1,
      baselineStage: "picker-calibration-baseline",
      calibration:
        "1.5 export scale inferred from 84 px thumbnail / w-14 (56 CSS px) and 36 px list inset / px-margin (24 CSS px). Rounded 392 × 1067 CSS viewport produces 588 × 1601 PNGs, one pixel taller than the export; preserved without rescaling. Baseline was recaptured after layout refinement to correct the initial scale assumption; no before/after improvement claim for this frame. Two staged selections; source-only features/media are absent.",
    },
    {
      key: "training-program",
      reference: "train_my_program_prime_fitness_2",
      route: "/train?section=program",
      width: 341,
      height: 1600,
      scale: 1,
      baselineStage: "training-baseline",
      calibration:
        "Native phone frame. Six-week frozen assignment with four nonempty days per week. Selected week means browsing, not inferred completion; rest-day/cardio prescriptions and coach doctrine are absent from the fixture.",
    },
    {
      key: "training-history",
      reference: "train_history_prime_fitness_1",
      route: "/train?section=history",
      width: 395,
      height: 1600,
      scale: 1,
      baselineStage: "training-baseline",
      calibration:
        "Native phone frame. Three completed native workouts; latest expanded with frozen exercise snapshots and actual logged sets. Source monthly summaries, PR badges and workout-card export are not available here.",
    },
    {
      key: "progress-strength",
      reference: "progress_strength_prime_fitness",
      route: "/progress?section=strength",
      width: 373,
      height: 1600,
      scale: 1,
      baselineStage: "progress-baseline",
      calibration:
        "Native phone viewport. Two completed weighted performances; source counts, report exports and volume-distribution content differ.",
    },
    {
      key: "progress-body",
      reference: "progress_body_wellness_prime_fitness",
      route: "/progress?section=body",
      width: 425,
      height: 1600,
      scale: 1,
      baselineStage: "progress-baseline",
      calibration:
        "Native phone viewport. Three recorded measurements; application retains a measurement sheet and self-reported wellness. No resting-heart-rate or recovery claims are fabricated.",
    },
    {
      key: "progress-photos",
      reference: "progress_photos_prime_fitness",
      route: "/progress?section=photos",
      width: 445,
      height: 1600,
      scale: 1,
      baselineStage: "progress-baseline",
      calibration:
        "Native phone viewport. Four synthetic test images through mocked signed URLs; no real photos or source-model photos. Privacy and archive controls remain real application flows.",
    },
    {
      key: "staff-members",
      reference: "staff_members_list_prime_fitness",
      route: "/admin/members",
      width: 1280,
      height: 1062,
      scale: 1.25,
      calibration:
        "PNG sidebar is 300 px; exported HTML fixes it at 240 CSS px. 1.25 export scale inferred from that anchor.",
    },
    {
      key: "staff-pods",
      reference: "staff_pods_management_prime_fitness",
      route: "/admin/pods",
      width: 1280,
      height: 1376,
      scale: 1,
      calibration: "Native PNG viewport; sidebar matches the exported 240 CSS px anchor.",
    },
    {
      key: "staff-review",
      reference: "staff_review_queue_prime_fitness",
      route: "/admin/pv",
      width: 1283,
      height: 1333,
      scale: 1.2,
      calibration:
        "1.2 export scale inferred from two anchors: 288 px sidebar / 240 CSS px and about 67 px toolbar / 56 CSS px. Rounded CSS viewport; both captures open the same synthetic claim. Content and typography still differ.",
      baselineStage: "review-baseline",
    },
    {
      key: "train",
      reference: "train_workout_prime_fitness_1",
      route: "/train",
      width: 360,
      height: 1600,
      scale: 1,
      calibration:
        "Native mobile PNG viewport. Member-refinement baseline and current both show the same scheduled five-exercise program. Original free-session baseline remains separate.",
      baselineStage: "member-baseline",
    },
    {
      key: "profile",
      reference: "profile_hub_prime_fitness",
      route: "/profile",
      width: 415,
      height: 1600,
      scale: 1,
      calibration: "Native mobile PNG viewport.",
      baselineStage: "member-baseline",
    },
    {
      key: "today",
      reference: "today_prime_fitness_1",
      route: "/today",
      width: 377,
      height: 1600,
      scale: 1,
      calibration:
        "Native mobile viewport. Scheduled five-exercise program; synthetic food and completed history. Source media and prior-performance content differ.",
      baselineStage: "daily-baseline",
    },
    {
      key: "nutrition",
      reference: "nutrition_daily_hub_prime_fitness",
      route: "/nutrition",
      width: 313,
      height: 1600,
      scale: 1,
      calibration:
        "Native 313 px reference viewport. Three logged meals with actual fixture targets; source totals differ. Offline metadata stays visible.",
      baselineStage: "daily-baseline",
    },
    {
      key: "progress",
      reference: "progress_prime_fitness_1",
      route: "/progress",
      width: 363,
      height: 1600,
      scale: 1,
      calibration:
        "Native mobile overview viewport. Source embeds strength trends/PRs; application keeps them under Strength. This composition gap remains open; metric scopes differ.",
      baselineStage: "daily-baseline",
    },
  ];
  const output = `artifacts/stitch-comparison/${stage}`;
  mkdirSync(output, { recursive: true });
  for (const entry of cases) {
    const selectedKeys = process.env["PW_STITCH_KEYS"]?.split(",");
    if (selectedKeys && !selectedKeys.includes(entry.key)) continue;
    const context = await browser.newContext({
      baseURL: "http://127.0.0.1:3173",
      viewport: { width: entry.width, height: entry.height },
      deviceScaleFactor: entry.scale,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    try {
      const backend = await fakeBackend(context);
      seedAdminPods(backend);
      seedPvReviews(backend);
      await trainingFeatures(context, {
        guidance: true,
        cardio: true,
        scheduling: entry.key === "train" || entry.key === "today",
      });
      await context.route("**/rest/v1/rpc/get_cardio_history", (route) =>
        route.fulfill({ json: [] }),
      );
      const version = crypto.randomUUID();
      const names = [
        "Incline Barbell Bench Press",
        "Weighted Dips",
        "Cable Crossover Flyes",
        "EZ-Bar Skullcrushers",
        "Triceps Rope Pushdown",
      ];
      const exercises = names.map((name, position) => ({
        ...backend.tables.exercises![0],
        id: crypto.randomUUID(),
        name_en: name,
        name_ar: name,
        muscle: position < 3 ? "chest" : "triceps",
      }));
      backend.tables.exercises!.push(...exercises);
      const assignment = crypto.randomUUID();
      backend.tables.program_assignments = [
        { id: assignment, member_id: userId, program_version_id: version, active: true },
      ];
      backend.tables.program_schedules = [
        {
          id: crypto.randomUUID(),
          assignment_id: assignment,
          mode: "rotation",
          start_date: "2026-11-12",
        },
      ];
      backend.tables.session_occurrences = [
        {
          id: crypto.randomUUID(),
          assignment_id: assignment,
          program_version_id: version,
          week: 1,
          day: 1,
          ordinal: 0,
          due_date: null,
          status: "scheduled",
        },
      ];
      backend.tables.program_versions = [
        {
          id: version,
          name: "Strength & Hypertrophy II",
          version: 1,
          weeks: 1,
          items: exercises.map((exercise, position) => ({
            ...exercise,
            id: crypto.randomUUID(),
            exercise_id: exercise.id,
            week: 1,
            day: 1,
            position,
            target_sets: position < 2 ? 4 : 3,
            target_reps: position < 2 ? "6–8" : "10–12",
            logging_mode: "weighted_reps",
            load_convention: "external_total",
          })),
        },
      ];
      if (entry.key === "training-program") {
        const template = backend.tables.program_versions[0]!;
        template.weeks = 6;
        template.items = Array.from({ length: 6 }, (_, week) =>
          [1, 2, 4, 6].flatMap((day) =>
            exercises.map((exercise, position) => ({
              ...exercise,
              id: crypto.randomUUID(),
              exercise_id: exercise.id,
              week: week + 1,
              day,
              position,
              target_sets: position < 2 ? 4 : 3,
              target_reps: position < 2 ? "6–8" : "10–12",
              logging_mode: "weighted_reps",
              load_convention: "external_total",
            })),
          ),
        ).flat();
      }
      const page = await context.newPage();
      if (entry.key.startsWith("training-")) {
        await page.clock.setFixedTime(new Date("2026-11-12T10:00:00Z"));
      }
      if (entry.key === "training-history") {
        backend.tables.workout_sessions = [12, 10, 8].map((day, index) => ({
          id: `00000000-0000-4000-8000-00000006300${index}`,
          member_id: userId,
          title: ["Chest & Triceps Density", "Back & Biceps", "Legs & Core"][index],
          origin: "native",
          started_at: `2026-11-${String(day).padStart(2, "0")}T09:00:00Z`,
          finished_at: `2026-11-${String(day).padStart(2, "0")}T09:50:00Z`,
        }));
        backend.tables.workout_exercises = backend.tables.workout_sessions.flatMap((session) =>
          exercises.slice(0, 3).map((exercise, position) => ({
            id: crypto.randomUUID(),
            member_id: userId,
            session_id: session.id,
            exercise_id: exercise.id,
            position,
            snapshot: exercise,
          })),
        );
        backend.tables.set_logs = backend.tables.workout_exercises.flatMap((slot) =>
          [1, 2, 3].map((number) => ({
            id: crypto.randomUUID(),
            member_id: userId,
            session_id: slot.session_id,
            workout_exercise_id: slot.id,
            exercise_id: slot.exercise_id,
            set_number: number,
            reps: 10,
            weight_kg: 60 + number * 5,
            rpe: 8,
            set_role: "working",
            side: "bilateral",
            logging_mode: "weighted_reps",
            load_convention: "external_total",
            created_at: "2026-11-12T09:10:00Z",
          })),
        );
      }
      if (entry.key === "training-cardio") {
        await context.route("**/rest/v1/rpc/get_cardio_history", (route) =>
          route.fulfill({
            json: [
              {
                id: "00000000-0000-4000-8000-000000064000",
                member_id: userId,
                activity: "walk",
                log_date: "2026-11-12",
                duration_seconds: 2700,
                distance_m: null,
                incline_pct: null,
                resistance: null,
                heart_rate: null,
                notes: "",
                intervals: null,
                revision: 1,
                deleted_at: null,
              },
            ],
          }),
        );
      }
      if (entry.key.startsWith("progress-")) {
        await page.clock.setFixedTime(new Date("2026-11-12T10:00:00Z"));
        backend.tables.workout_sessions = ["2026-10-15", "2026-11-12"].map((day, index) => ({
          id: `00000000-0000-4000-8000-00000006200${index}`,
          member_id: userId,
          title: "Synthetic strength session",
          origin: "native",
          started_at: `${day}T10:00:00Z`,
          finished_at: `${day}T10:45:00Z`,
        }));
        backend.tables.set_logs = backend.tables.workout_sessions.map((session, index) => ({
          id: `00000000-0000-4000-8000-00000006201${index}`,
          member_id: userId,
          session_id: session.id,
          exercise_id: exercises[0]!.id,
          reps: 8,
          weight_kg: 80 + index * 10,
          logging_mode: "weighted_reps",
          load_convention: "external_total",
          set_role: "working",
          side: "bilateral",
          created_at: session.started_at,
        }));
        backend.tables.body_measurements = ["2026-10-01", "2026-10-22", "2026-11-12"].map(
          (day, index) => ({
            id: `00000000-0000-4000-8000-00000006202${index}`,
            member_id: userId,
            measured_on: day,
            weight_kg: 85 - index,
            waist_cm: 86 - index,
            body_fat_pct: 20 - index,
          }),
        );
        backend.tables.progress_photos = [
          "2026-10-01",
          "2026-10-15",
          "2026-11-01",
          "2026-11-12",
        ].map((day, index) => ({
          id: `00000000-0000-4000-8000-00000006203${index}`,
          member_id: userId,
          pose: "front",
          taken_on: day,
          created_at: `${day}T12:00:00Z`,
          path: `${userId}/synthetic-${index}.jpg`,
        }));
        await context.route("**/storage/v1/**", async (route) => {
          if (route.request().method() === "POST") {
            const paths = route.request().postDataJSON().paths as string[];
            await route.fulfill({
              json: paths.map((path) => ({
                path,
                signedURL: `/object/sign/progress-photos/${path}?token=synthetic`,
              })),
            });
          } else {
            // Deliberately recognizable test artwork: never capture a real member image.
            await route.fulfill({
              contentType: "image/svg+xml",
              body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#151f33"/><rect x="24" y="24" width="252" height="352" rx="16" fill="none" stroke="#d4af37"/><text x="150" y="195" fill="#f1f5f9" font-family="sans-serif" font-size="18" text-anchor="middle">SYNTHETIC PHOTO</text><text x="150" y="225" fill="#94a3b8" font-family="sans-serif" font-size="14" text-anchor="middle">Visual review fixture</text></svg>',
            });
          }
        });
      }
      if (["today", "nutrition", "progress"].includes(entry.key)) {
        // Stable Cairo activity dates and sanitized, populated daily views for both stages.
        await page.clock.setFixedTime(new Date("2026-11-12T10:00:00Z"));
        backend.tables.food_logs = ["breakfast", "lunch", "dinner"].map((meal, index) => ({
          id: `00000000-0000-4000-8000-00000006100${index}`,
          member_id: userId,
          name: ["Oats & yogurt", "Chicken & rice", "Lentil soup"][index],
          meal,
          log_date: "2026-11-12",
          calories: [500, 650, 400][index],
          protein_g: 40,
          carbs_g: 60,
          fat_g: 14,
          grams: 250,
        }));
        backend.tables.water_logs = [
          {
            id: "00000000-0000-4000-8000-000000061010",
            member_id: userId,
            log_date: "2026-11-12",
            ml: 1750,
          },
        ];
        backend.tables.workout_sessions = [0, 1].map((index) => ({
          id: `00000000-0000-4000-8000-00000006102${index}`,
          member_id: userId,
          origin: "native",
          title: "Completed synthetic session",
          started_at: `2026-11-${10 + index}T10:00:00Z`,
          finished_at: `2026-11-${10 + index}T10:45:00Z`,
          activity_date: `2026-11-${10 + index}`,
        }));
      }
      await page.goto(entry.route);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      if (entry.key === "staff-review") {
        await page
          .getByRole("region", { name: "Claim review table", exact: true })
          .getByRole("button")
          .first()
          .click();
        await expect(
          page
            .getByRole("dialog", { name: "Claim review", exact: true })
            .getByLabel("Decision reason", { exact: true }),
        ).toBeEnabled();
      }
      if (entry.key === "training-active") {
        await page.getByRole("button", { name: "Start this day", exact: true }).first().click();
        const first = page.getByRole("group", { name: "Planned set 1", exact: true });
        await first.getByLabel("kg", { exact: true }).fill("85");
        await first.getByLabel("Reps", { exact: true }).fill("10");
        await page.getByRole("button", { name: "Log set 1", exact: true }).click();
        const second = page.getByRole("group", { name: "Planned set 2", exact: true });
        await second.getByLabel("kg", { exact: true }).fill("90");
        await second.getByLabel("Reps", { exact: true }).fill("8");
      }
      if (entry.key === "training-complete") {
        await page.getByRole("button", { name: "Start this day", exact: true }).first().click();
        for (let exercise = 0; exercise < exercises.length; exercise++) {
          const card = page.locator(`[data-exercise-id="${exercises[exercise]!.id}"]`);
          if (exercise > 0) await card.locator("button[aria-expanded]").click();
          for (let number = 1; number <= (exercise < 2 ? 4 : 3); number++) {
            const group = page.getByRole("group", { name: `Planned set ${number}`, exact: true });
            await group.getByLabel("kg", { exact: true }).fill(exercise < 2 ? "80" : "25");
            await group.getByLabel("Reps", { exact: true }).fill(exercise < 2 ? "8" : "12");
            await page.getByRole("button", { name: `Log set ${number}`, exact: true }).click();
          }
        }
        await page.clock.setFixedTime(new Date("2026-11-12T10:52:00Z"));
        await page.getByRole("button", { name: "Finish workout", exact: true }).click();
        await page.getByRole("button", { name: "Save workout", exact: true }).click();
        if (stage === "after")
          await expect(page.locator("[data-workout-complete]")).toContainText("52:00");
        // Capture the same hub state in both stages. Program-origin completion
        // visibility is verified separately, without masking its navigation bug.
        await expect(
          page.getByRole("button", { name: "Start this day", exact: true }).first(),
        ).toBeVisible();
        await page.goto("/train");
        await expect(page.locator("[data-workout-complete]")).toContainText("52:00");
      }
      if (entry.key === "training-cardio") {
        const hiit = page.getByRole("region", { name: "HIIT", exact: true });
        await hiit.getByLabel("Work seconds", { exact: true }).fill("45");
        await hiit.getByLabel("Rest seconds", { exact: true }).fill("15");
        await hiit.getByLabel("Rounds", { exact: true }).fill("12");
        await hiit.getByLabel("Preparation seconds", { exact: true }).fill("0");
        await hiit.getByRole("button", { name: "Start HIIT", exact: true }).click();
        await expect(hiit.locator("[data-interval-clock]")).toContainText("0:45");
        await expect(hiit).toContainText("11:45");
      }
      if (entry.key === "training-picker") {
        await page.getByRole("button", { name: "Start workout", exact: true }).click();
        await page.getByRole("button", { name: "Add exercise", exact: true }).click();
        const picker = page.getByRole("dialog", { name: "Add exercise", exact: true });
        await picker
          .getByRole("navigation", { name: "Exercise views", exact: true })
          .getByRole("button", { name: "All", exact: true })
          .click();
        const add = picker.getByRole("button", { name: "Add", exact: true });
        await add.first().click();
        await add.first().click();
        await expect(
          picker.getByRole("button", { name: "Insert selected exercises", exact: true }),
        ).toContainText("2");
      }
      if (entry.key === "training-history") {
        await page
          .getByRole("button", { name: /^View workout details:/ })
          .first()
          .click();
        await expect(
          page.getByText("Incline Barbell Bench Press", { exact: true }).first(),
        ).toBeVisible();
      }
      await page.evaluate(() => document.fonts.ready);
      await expect(
        page.locator('[role="status"]:visible').filter({ hasText: /^(Loading|جارٍ تحميل)/ }),
      ).toHaveCount(0);
      if (entry.key === "train")
        await expect(
          page.locator("[data-scheduled-preview] [data-session-exercises] > li"),
        ).toHaveCount(5);
      if (entry.key === "today")
        await expect(page.locator("[data-stitch-today-session] ol > li")).toHaveCount(5);
      if (entry.key === "nutrition")
        await expect(page.locator("[data-stitch-nutrition-summary]")).toContainText("1,550");
      if (entry.key === "progress-strength")
        await expect(page.locator("[data-stitch-strength-trend] svg").first()).toBeVisible();
      if (entry.key === "progress-body")
        await expect(page.locator("[data-stitch-body-metrics]")).toContainText("83");
      if (entry.key === "progress-photos") {
        await page
          .getByLabel("Before photo", { exact: true })
          .selectOption({ label: "2026-10-01" });
        await page.getByLabel("After photo", { exact: true }).selectOption({ label: "2026-11-12" });
        await expect(page.getByAltText("Before: 2026-10-01", { exact: true })).toBeVisible();
      }
      await page.evaluate(() =>
        Promise.all([...document.images].map((image) => image.decode().catch(() => {}))),
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `${output}/${entry.key}.png`,
        animations: "disabled",
      });
    } finally {
      await context.close();
    }
  }
  writeFileSync(`${output}/manifest.json`, JSON.stringify(cases, null, 2));
});
