import { expectAccessible, word } from "../fixtures/sign-in-words.ts";
import { expect, submitUsername, test } from "../fixtures/test.ts";

// People and access plan, 1.10: Keycloak's sign-in pages carry the words of design/sign-in-pages.md, through the
// theme in set-piece-project, and pass axe. password.spec.ts checks the forgotten and new password pages.

test("[1.10] the username and password pages have Setpiece's words and pass axe", async ({ page }) => {
  await page.goto("/auth/login");
  await expect(page).toHaveTitle(word("loginTitle"));
  await expect(page.getByRole("heading", { level: 1, name: word("loginAccountTitle"), exact: true })).toBeVisible();
  await expect(page.getByLabel(word("usernameOrEmail"), { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: word("doLogIn"), exact: true })).toBeVisible();
  await expectAccessible(page);

  await submitUsername(page, "alice");
  await expect(page.getByLabel(word("usernameOrEmail"))).toHaveValue("test-dev");
  await expect(page.getByLabel(word("password"), { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: word("restartLoginTooltip") })).toBeVisible();
  await expectAccessible(page);
});

test("[1.10] a sign-in that can't continue says so, links back to the app and passes axe", async ({ page, context, baseURL }) => {
  await page.goto("/auth/login");
  await context.clearCookies();
  await submitUsername(page, "alice");
  await expect(page.getByRole("heading", { level: 1, name: word("errorTitle") })).toBeVisible();
  await expect(page.getByText(word("cookieNotFoundMessage"))).toBeVisible();
  await expect(page.getByRole("link", { name: word("backToApplication") })).toHaveAttribute("href", `${baseURL}/`);
  await expectAccessible(page);
});
