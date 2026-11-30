import { expect, test } from "vitest";
import { withSecurityHeaders } from "./security-headers";

test("adds baseline headers and keeps the response and any header a route set", async () => {
  const response = withSecurityHeaders(
    new Response("ok", { status: 201, headers: { "Referrer-Policy": "no-referrer" } }),
  );
  expect(response.status).toBe(201);
  expect(await response.text()).toBe("ok");
  expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
});
