import { expect, test } from "vitest";
import { inviteShareText } from "@/features/admin/admin-invites";

test("the invite message is bilingual, links to sign-up and carries no email", () => {
  const en = inviteShareText("https://example.test");
  expect(en.url).toMatch(/^https:\/\/example\.test\/.*auth\?mode=signup$/);
  expect(en.message).toContain(en.url);
  expect(en.message).not.toMatch(/@/);
  expect(en.message).toContain("Create your account");
  expect(en.message).toContain("اعمل حسابك");
});
