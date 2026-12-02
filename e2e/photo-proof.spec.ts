import { test, expect } from "@playwright/test";
import { userId, fakeBackend } from "./support/fake-backend";
import { seedPvReviews } from "./support/helpers";

// A 1×1 PNG: real image bytes, so the phone-side JPEG conversion runs as it would for a photo.
const png = {
  name: "proof.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64",
  ),
};

test("a member attaches photo proof to a PV claim: record first, then the file", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.pv_tasks = [
    {
      id: crypto.randomUUID(),
      title_en: "Weekly accountability",
      title_ar: null,
      points: 50,
      active: true,
      created_by: userId,
      created_at: "2026-10-01T10:00:00Z",
      description: null,
    },
  ];
  const uploads: string[] = [];
  await context.route("**/storage/v1/object/pv-claim-photos/**", (route) => {
    uploads.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { Key: "pv-claim-photos/proof.jpg" } });
  });
  await page.goto("/rewards?section=activity");
  await page.getByRole("button", { name: "Claim PV", exact: true }).click();
  await page.getByLabel("What did you do? (optional)").fill("Checked in with my circle.");
  await page.getByLabel("Photo proof (optional)").setInputFiles(png);
  await expect(page.getByText("Only you and the admins can see it.")).toBeVisible();
  await page.getByRole("button", { name: "Submit claim", exact: true }).click();
  await expect.poll(() => uploads.length).toBe(1);
  const claim = backend.tables.pv_claims!.at(-1)!;
  const path = `${userId}/${claim.id}.jpg`;
  expect(backend.tables.pv_claim_photos).toEqual([
    expect.objectContaining({ claim_id: claim.id, member_id: userId, path }),
  ]);
  expect(uploads).toEqual([`/storage/v1/object/pv-claim-photos/${path}`]);
});

test("admins see a claim's photo proof and the queue removes proofs 30 days after a decision", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  seedPvReviews(backend);
  const claim = backend.tables.pv_claims![0]!;
  backend.tables.pv_claim_photos = [
    {
      claim_id: claim.id,
      member_id: claim.member_id,
      path: `${claim.member_id}/${claim.id}.jpg`,
      created_at: "2026-10-02T10:00:00Z",
    },
  ];
  const expired = { claim_id: crypto.randomUUID(), path: `${crypto.randomUUID()}/old.jpg` };
  let cleanupQuery = "",
    removedFiles: unknown = null,
    removedRows = "";
  await context.route("**/rest/v1/pv_claim_photos**", (route) => {
    const url = route.request().url();
    if (route.request().method() === "GET" && url.includes("pv_claims")) {
      cleanupQuery = decodeURIComponent(url);
      return route.fulfill({
        json: [
          { ...expired, pv_claims: { status: "approved", reviewed_at: "2026-09-01T00:00:00Z" } },
        ],
      });
    }
    if (route.request().method() === "DELETE") {
      removedRows = decodeURIComponent(url);
      return route.fulfill({ json: [{ claim_id: expired.claim_id }] });
    }
    return route.fallback();
  });
  await context.route("**/storage/v1/object/pv-claim-photos", (route) => {
    removedFiles = route.request().postDataJSON();
    return route.fulfill({ json: [] });
  });
  await context.route("**/storage/v1/object/sign/pv-claim-photos/**", (route) =>
    route.fulfill({ json: { signedURL: "/object/public/test/proof.gif" } }),
  );
  await page.goto(`/admin/pv?claim=${claim.id}`);
  await expect(page.getByRole("img", { name: "Photo proof from the member" })).toBeVisible();
  await expect.poll(() => removedRows).toContain(`claim_id=in.(${expired.claim_id})`);
  expect(cleanupQuery).toContain("pv_claims.status=in.(approved,rejected)");
  expect(cleanupQuery).toContain("pv_claims.reviewed_at=lt.");
  expect(removedFiles).toEqual({ prefixes: [expired.path] });
});

test("admins add a reward image and description that members see in the Shop", async ({
  page,
  context,
}) => {
  const backend = await fakeBackend(context);
  backend.tables.user_roles = [{ user_id: userId, role: "admin" }];
  const reward = crypto.randomUUID();
  backend.tables.rewards = [
    {
      id: reward,
      title_en: "Shaker bottle",
      title_ar: null,
      cost_pv: 100,
      stock: null,
      active: true,
      created_by: userId,
      description: null,
      image_path: null,
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
    },
  ];
  const uploads: string[] = [];
  await context.route("**/storage/v1/object/reward-images/**", (route) => {
    uploads.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { Key: "reward-images/image.jpg" } });
  });
  await page.goto("/admin/shop?section=catalogue");
  await page.getByRole("button", { name: "Add image and description", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Reward image and description", exact: true });
  await drawer.getByLabel("Image (optional)").setInputFiles(png);
  await drawer
    .getByRole("textbox", { name: "Short description" })
    .fill("Keeps water cold all session.");
  await drawer.getByRole("button", { name: "Save reward details", exact: true }).click();
  await expect(drawer).toHaveCount(0);
  const saved = backend.tables.rewards[0]!;
  expect(saved.description).toBe("Keeps water cold all session.");
  expect(String(saved.image_path)).toMatch(new RegExp(`^${reward}/[0-9a-f-]{36}\\.jpg$`));
  expect(uploads).toEqual([`/storage/v1/object/reward-images/${String(saved.image_path)}`]);
  await page.goto("/rewards?section=shop");
  await expect(page.getByText("Keeps water cold all session.")).toBeVisible();
  await expect(page.locator(`img[src*="/object/public/reward-images/${reward}/"]`)).toBeVisible();
});
