import { expect, test } from "@playwright/test";
import { catalogue } from "../src/messages/catalogue";

// AN-04, AF-05, AF-07: the shell under the strict content policy, in Chromium
// and Firefox, with no CSP violation. Opening the person menu matters: Radix
// adds a <style> element only then (research/R3-shell-and-kit.md). /auth/me and
// /api are stubbed so later issues that call them keep this test green.
test("the shell renders under script-src 'self' with no CSP violation", async ({ page }) => {
  const consoleCsp: string[] = [];
  page.on("console", (m) => {
    if (/content.security.policy/i.test(m.text())) consoleCsp.push(m.text());
  });
  // Reported through a binding, so violations on every page visited are kept.
  const violations: string[] = [];
  await page.exposeFunction("reportCsp", (v: string) => violations.push(`${page.url()} ${v}`));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { reportCsp(v: string): void }).reportCsp(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  await page.route("**/auth/me", (r) =>
    r.fulfill({ json: { personId: "00000000-0000-4000-8000-000000000001", name: "Alice Test", email: null, organisation: "Development" } }),
  );
  await page.route("**/api/**", (r) => r.fulfill({ json: [] }));

  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("script-src 'self'");

  await expect(page.getByRole("link", { name: "Examples" }).first()).toBeVisible();
  for (const slot of ["Floors", "Projects", "Library"]) {
    const item = page.getByRole("button", { name: new RegExp(`^${slot}`) });
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item).toContainText("Coming later");
  }
  await expect(page.getByTestId("build-stamp")).toHaveText(/^v\d+\.\d+\.\d+ · abc1234$/);

  expect(violations, "before the person menu opens").toEqual([]);
  await page.getByTestId("person-name").click();
  await expect(page.getByRole("menuitem", { name: "My profile" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await page.getByRole("menuitem", { name: "My profile" }).click();
  await expect(page).toHaveURL(/\/me$/);

  await page.goto("/examples/abc");
  await expect(page.getByRole("link", { name: "Examples" }).first()).toHaveAttribute("data-active", "true");

  await page.goto("/signed-out");
  await expect(page.getByRole("link", { name: "Sign in again" })).toBeVisible();
  await expect(page.getByTestId("person-name")).toHaveCount(0);

  for (const unknown of ["/nope", "/examples/abc/extra", "/me/x"]) {
    await page.goto(unknown);
    await expect(page.getByRole("heading", { name: catalogue["not-found"]!.title })).toBeVisible();
    await expect(page.getByTestId("person-name")).toBeVisible();
  }

  expect(violations).toEqual([]);
  expect(consoleCsp).toEqual([]);
});
