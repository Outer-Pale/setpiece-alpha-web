import { checkA11y, expect, test } from "../fixtures/test.ts";

// People and access plan, 1.8: a person in no organisation is told so and can sign out; any other refusal still
// says "You can't do this". Words are design/message-catalogue.md's.
const TITLE = "Your account isn't set up";

test("[1.8] a person in no organisation sees that their account isn't set up, and can sign out", async ({ personPage }) => {
  const page = await personPage("noOrganisation");
  for (const path of ["/", "/examples", "/examples/00000000-0000-7000-8000-000000000000", "/me"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: TITLE }), path).toBeVisible();
    await expect(page.getByRole("navigation"), path).toHaveCount(0);
  }
  await checkA11y(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("/signed-out");
  await expect(page.getByRole("heading", { level: 1, name: "You are signed out" })).toBeVisible();
});

test("[1.8] a person whose organisation the platform doesn't know is refused with You can't do this", async ({ personPage }) => {
  const page = await personPage("unknownTenant");
  await page.goto("/examples");
  await expect(page.getByRole("heading", { name: "You can't do this" })).toBeVisible();
  await expect(page.getByRole("heading", { name: TITLE })).toHaveCount(0);
});
