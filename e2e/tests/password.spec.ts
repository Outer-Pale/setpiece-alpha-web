import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { emailedLink, mailboxUrl, newPerson } from "../fixtures/new-person.ts";
import { expect, test } from "../fixtures/test.ts";

// People and access plan, 1.5: a new person's password is temporary, and a forgotten one is reset by email. Each
// test makes its own person, because both change a password. Fields and forms are found by Keycloak's ids; its
// words are the platform's theme's.

/** Submits Keycloak's form by its field, without the click Firefox can drop (see submitUsername, OP-462). */
async function submit(page: Page, fields: Record<string, string>): Promise<void> {
  for (const [id, value] of Object.entries(fields)) await page.locator(`#${id}`).fill(value);
  await page
    .locator(`form:has(#${Object.keys(fields)[0]})`)
    .evaluate((form: HTMLFormElement) => form.requestSubmit(form.querySelector<HTMLElement>("[type=submit]")));
}

async function expectSignedIn(page: Page): Promise<void> {
  await page.waitForURL("/examples");
  await expect(page.getByTestId("person-name")).toHaveText("New Person");
}

test("[1.5] a first sign-in with a temporary password makes the person choose their own", async ({ page }) => {
  const { username, temporaryPassword } = newPerson();
  const own = randomUUID();
  await page.goto("/examples");
  await submit(page, { username });
  await submit(page, { password: temporaryPassword });
  await submit(page, { "password-new": own, "password-confirm": own });
  await expectSignedIn(page);
});

test("[1.5] a forgotten password is reset from the emailed link, and only the new one works after", async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(!mailboxUrl, "needs a mailbox (MAILBOX_URL, see e2e.yml)");
  const { username, email, temporaryPassword } = newPerson();
  const chosen = randomUUID();
  await page.goto("/examples");
  await submit(page, { username });
  await page.getByRole("link", { name: /forgot/i }).click();
  await page.waitForURL(/\/reset-credentials/);
  await submit(page, { username });
  // The platform answers after 4 s whoever was asked for (its .github/mail-probe checks that), with the first page again
  // and a message above the field.
  await expect(page.locator("#kc-form-login #username")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".kc-feedback-text")).toContainText(/email/i);

  await page.goto(await emailedLink(email));
  await submit(page, { "password-new": chosen, "password-confirm": chosen });
  await expectSignedIn(page);

  // A browser that has never signed in: the old password is refused, the new one works.
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const other = await context.newPage();
  await other.goto("/examples");
  await submit(other, { username });
  await submit(other, { password: temporaryPassword });
  await expect(other.locator("#input-error, #input-error-password").first()).toBeVisible();
  await submit(other, { password: chosen });
  await expectSignedIn(other);
  await context.close();
});
