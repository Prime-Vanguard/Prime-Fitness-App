# Prime Fitness roadmap: December 2026

Status on 2026-12-01: the Forge redesign, Today briefing, share card, friends feed, active-workout
tuning and the live-test fixes are shipped (PRs #20–#36). This plan covers what is left: the
features the live test found missing, open loose ends, and new improvements that would lift the
member experience most.

Rules for every item: one branch per item, forward migrations only, RLS stays authoritative, no
public SECURITY DEFINER functions, English + Arabic + RTL + keyboard access are part of done, and
production migrations need the founder's yes.

## Priority at a glance

| #   | Item                                     | Why it matters                                              | Size | Server change    |
| --- | ---------------------------------------- | ----------------------------------------------------------- | ---- | ---------------- |
| 0.1 | Turn on leaked password protection       | Only open advisor warning                                   | XS   | Dashboard switch |
| 0.2 | Founder review + low-end Android test    | New look not yet signed off                                 | S    | No               |
| 1.1 | Rank and streak on the share card        | Every shared card advertises the game                       | S    | No               |
| 1.2 | Post to feed from history                | Feed only fills from the debrief today                      | S    | No               |
| 1.3 | WhatsApp invite share                    | WhatsApp is the main channel                                | S    | No               |
| 1.4 | Water goal for members                   | Coaches already set one; members without it saw a fixed 2 L | S    | No               |
| 1.5 | ~~Plate calculator and warm-up sets~~    | Already shipped: "Plates & warm-up" on barbell exercises    | —    | —                |
| 2.1 | XP for cardio and challenges             | Half of training earns nothing                              | M    | Yes              |
| 2.2 | Weekly cardio target                     | Gives cardio a goal and a bar                               | S    | Small            |
| 2.3 | Editable PV tasks                        | Admin can only hide tasks                                   | S    | Yes              |
| 2.4 | Photo proof for PV claims; reward images | Fewer "needs info" loops; a shop worth browsing             | M    | Yes (storage)    |
| 2.5 | Weekly league                            | Turns the leaderboard into a reason to come back            | M    | Yes              |
| 3.1 | Web push reminders                       | No way to bring members back today                          | L    | Yes              |
| 3.2 | First-week quests                        | New members get no guided start                             | M    | Small            |
| 3.3 | Ramadan mode                             | Egypt-first; training and eating change for a month         | M    | Small            |
| 4.1 | Program templates and copy week          | Building 28 days one session at a time is slow              | M    | Yes              |
| 4.2 | Bulk review for claims and redemptions   | Admin queue grows with members                              | S    | No               |
| 4.3 | Coach feedback on workouts               | The coach link is the app's edge                            | M    | Yes              |
| 5.1 | Egyptian food catalogue                  | Search finds few local dishes                               | M    | Data only        |
| 5.2 | Barcode scan                             | Fastest way to log packaged food                            | M    | No               |

Suggested order: 0 → 1 (quick wins, no migrations) → 2.1, 2.3, 2.4 → 3.1 → the rest by founder
priority. Phase 1 can ship as one release; each Phase 2+ item is its own PR.

## Phase 0: housekeeping

**0.1 Leaked password protection.** Deferred: it needs a paid Supabase plan. Turn it on in
Authentication → password settings once the subscription is active.

**0.2 Founder review and device test.** Screenshots of Today, Train, active workout, debrief,
Progress, Nutrition and Rewards in EN and AR at 360px. Then one full workout on a low-end Android
phone: font load, LCP, scrolling, rest timer, offline sync.

**Open decisions carried over:**

- ~~Rest days for rotation-mode programs~~: decided 2026-12-01, the coach sets 0–6 per program.
- Wording on "Ex N of M" when exercises are skipped.

## Phase 1: quick wins (client only)

**1.1 Rank and streak on the share card.** Add the rank crest name and current streak to
`src/features/workouts/workout-share-card.tsx` (data from `useGamification`). Hide the streak
when it is 0. Done when: both formats render them in EN and AR, and the unit test for the layout
covers the zero-streak case.

**1.2 Post to feed from history.** Reuse `post-to-feed.tsx` from
`workout-history-detail.tsx` for finished native sessions that have no post yet. Done when: an
e2e test posts from history and the button changes to "Posted".

**1.3 WhatsApp invite share.** On invites, add "Share on WhatsApp" (`https://wa.me/?text=` with
the invite link) and "Copy link". The message has no email address in it. Also fill the coach
WhatsApp link in `src/lib/contact.ts` once the founder sends the number. Done when: both buttons
work on Android Chrome and fall back to copy on desktop.

**1.4 Water goal.** Coaches and admins already set `water_ml` on nutrition targets, and RLS keeps
targets coach-owned. Members without a coach goal now pick their own (1.5–4 L) on Nutrition; it is
saved on the device and a coach goal always replaces it. Move it to the server if members want it
on every device.

**1.5 Plate calculator and warm-up sets.** Already shipped: barbell exercises have "Plates &
warm-up" in their options (`src/features/programs/training-tools.tsx`).

## Phase 2: complete the game loop

**2.1 XP for cardio and challenges.**

- Cardio: award XP per Cairo day through `private.claim_activity_xp` (new kind `cardio`), with a
  minimum duration (e.g. 15 minutes) and the same weekly cap pattern as workouts. A workout and a
  cardio log on the same day both count.
- Challenges: XP to each member who meets the challenge goal when it ends, once per challenge.
- Update `xp_rules`, the debrief breakdown, the level-up source labels and the "gives no XP" copy.
- Tests: extend `check-progression.mjs` (caps, idempotency, paused members).

**2.2 Weekly cardio target.** Member sets minutes per week (default 150, the WHO baseline). Card
on the cardio panel with a progress bar; counts toward a weekly quest if the founder wants it.

**2.3 Editable PV tasks.** Admin can edit title, description and points. Edits never change claims
already approved (points are copied onto the ledger row). Audit log entry per edit.

**2.4 Photo proof and reward images.**

- Claims: optional photo on a PV claim, private bucket, owner + admins can read, deleted when the
  claim is decided plus 30 days. Reuse the progress-photo upload and deletion queue.
- Rewards: image and short description on each reward, public-read bucket, admin-only write.
- Tests: extend `check-photo-privacy.mjs`.

**2.5 Weekly league.** Groups of up to 30 members by similar weekly XP. Top 5 move up, bottom 5
move down on Sunday night, Cairo time. Opt-in, like the leaderboard today. Members who opted out
never appear. Shows on Rewards → Community and a one-line rank on Today.

## Phase 3: bring members back

**3.1 Web push reminders.**

- Notification types (each with its own switch, all off until the member opts in):
  - planned workout day;
  - streak at risk (evening, only if a shield would be used);
  - claim or redemption decided;
  - reactions on a post (daily digest, not one per reaction).
- Service worker `push` and `notificationclick` handlers in `scripts/service-worker.js`.
- Subscriptions table with RLS; sending from a scheduled Edge Function with VAPID keys kept in
  Supabase secrets.
- iOS needs the app installed to the home screen; show that hint there.
- Quiet hours by default (22:00–08:00 Cairo).

**3.2 First-week quests.** For a member's first 7 days, replace the weekly quests with a guided
set: log a workout, log a meal, do a body check, join a Pod or add a friend. Completing all of
them grants a badge. No new XP rules; reuse quest awards.

**3.3 Ramadan mode.**

- Member switch, or admin-wide dates.
- Meal slots become Suhoor and Iftar.
- Water reminders between iftar and suhoor only.
- Streak rules allow one extra rest day a week.
- Today shows training-time hints (e.g. after iftar).
- No changes to calorie targets without the coach.
- Arabic first.

## Phase 4: coach and admin speed

**4.1 Program templates and copy week.** "Save as template" on a program version; "New program
from template"; in the builder, "Copy week 1 to weeks 2–4". Templates are versioned like programs.
Done when: a 4-week program can be built from one week in under a minute.

**4.2 Bulk review.** Select several pending claims or redemptions and approve or reject them with
one note. The same per-item checks run server-side; partial failures are listed.

**4.3 Coach feedback on workouts.** The assigned coach can leave a short note on a finished
session; the member sees it in history and gets a notification. Members can turn notes off. RLS:
only the assigned coach writes; only the member and that coach read.

## Phase 5: nutrition that fits Egypt

**5.1 Egyptian food catalogue.** Add about 150 common dishes and portions (koshari, ful, ta'meya,
molokhia, fiteer, baladi bread...) with sourced macros, in EN and AR, as a catalogue SQL file like
the exercise catalogue. Search should match Arabic and common transliterations.

**5.2 Barcode scan.** Camera scan (BarcodeDetector where available, a small fallback library
otherwise) in the existing food-scanning feature. Look the code up in Open Food Facts with no
member data in the request; cache found items to the shared food catalogue after admin review.
Offline: queue the code and resolve it later.

## Not planned, on purpose

- Step counts from Health Connect or HealthKit: a PWA can't read them.
- In-app chat with coaches: WhatsApp already does this; link to it instead.
- Public profiles and discovery: the feed stays friends and Pod only.
- Fake urgency, countdowns or invented member counts.

## How every item is verified

- `npm run lint`, `npm run typecheck`, `npx vitest run`, `npm run build`, `npx playwright test`,
  `npm run test:pages`.
- Database items: `npm run test:database`, `npm run test:security`, `npm run test:performance`,
  then the Supabase advisors after the production migration.
- UI items: a screenshot check in EN and AR at 360px and 1280px, reduced motion and Celebrations
  Off.
