import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { passwordWords } from "../../web/src/messages/password-words.ts";
import { emailedLink, mailboxUrl, newPerson } from "../fixtures/new-person.ts";
import { expectAccessible, word } from "../fixtures/sign-in-words.ts";
import { expect, test } from "../fixtures/test.ts";

// People and access plan, 1.5: a new person's password is temporary, and a forgotten one is reset by email. Each
// test makes its own person, because both change a password. Fields and forms are found by Keycloak's ids; the
// words are design/sign-in-pages.md's, as in sign-in-pages.spec.ts.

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

async function expectNewPasswordPage(page: Page, message: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 1, name: word("updatePasswordTitle") })).toBeVisible();
  await expect(page.getByText(word(message))).toBeVisible();
  await expectAccessible(page);
}

test("[1.5] a first sign-in with a temporary password makes the person choose their own", async ({ page }) => {
  const { username, password } = newPerson();
  const own = randomUUID();
  await page.goto("/examples");
  await submit(page, { username });
  await submit(page, { password });
  await expectNewPasswordPage(page, "updatePasswordMessage");
  await submit(page, { "password-new": own, "password-confirm": own });
  await expectSignedIn(page);
});

test("[1.5] a forgotten password is reset from the emailed link, and only the new one works after", async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(!mailboxUrl, "needs a mailbox (MAILBOX_URL, see e2e.yml)");
  test.setTimeout(60_000); // the platform holds the answer for 4 s, and the email takes its own time
  const { username, email, password } = newPerson({ temporary: false });
  const chosen = randomUUID();
  await page.goto("/examples");
  await submit(page, { username });
  await page.getByRole("link", { name: word("doForgotPassword") }).click();
  await page.waitForURL(/\/reset-credentials/);
  await expect(page.getByRole("heading", { level: 1, name: word("emailForgotTitle") })).toBeVisible();
  await expect(page.getByText(word("emailInstruction"))).toBeVisible();
  await expectAccessible(page);
  await submit(page, { username });
  // The platform answers after 4 s whoever was asked for (its .github/mail-probe checks that), with the first page again
  // and a message above the field.
  await expect(page.locator("#kc-form-login #username")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(word("emailSentMessage"))).toBeVisible();
  await expectAccessible(page);

  await page.goto(await emailedLink(email));
  await expectNewPasswordPage(page, "resetPasswordMessage");
  await submit(page, { "password-new": chosen, "password-confirm": chosen });
  await expectSignedIn(page);

  // A browser that has never signed in: the old password is refused, the new one works.
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const other = await context.newPage();
  await other.goto("/examples");
  await submit(other, { username });
  await submit(other, { password });
  await expect(other.locator("#input-error, #input-error-password").first()).toBeVisible();
  await submit(other, { password: chosen });
  await expectSignedIn(other);
  await context.close();
});

test("[3.10] Change password on My profile opens Keycloak's page and comes back, cancelled or changed", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000); // four trips to Keycloak
  const { username, password } = newPerson({ temporary: false });
  const chosen = randomUUID();
  await page.goto("/me");
  await submit(page, { username });
  await submit(page, { password });
  await page.waitForURL("/me");
  const change = page.getByRole("button", { name: passwordWords["password.submit"] });

  await change.click();
  // They signed in a moment ago, so Keycloak goes straight to the new password, with no message above it.
  await expect(page.getByRole("heading", { level: 1, name: word("updatePasswordTitle") })).toBeVisible();
  for (const message of ["updatePasswordMessage", "resetPasswordMessage"]) await expect(page.getByText(word(message))).toHaveCount(0);
  await expectAccessible(page);
  // Submitted without a click, as in submit() above.
  await page.locator("form:has(#password-new)").evaluate((form: HTMLFormElement) => {
    form.requestSubmit(form.querySelector<HTMLElement>("[name=cancel-aia]"));
  });
  await page.waitForURL("/me");
  await expect(change).toBeVisible();
  await expect(page.getByText(passwordWords["password.done"])).toHaveCount(0);
  await expect(page.getByText(passwordWords["password.failed.title"])).toHaveCount(0);

  await change.click();
  await submit(page, { "password-new": chosen, "password-confirm": chosen });
  await page.waitForURL("/me");
  await expect(page.getByText(passwordWords["password.done"])).toBeFocused();
  await expect(page.getByTestId("person-name")).toHaveText("New Person");
  await expectAccessible(page);
  await page.reload();
  await expect(change).toBeVisible();
  await expect(page.getByText(passwordWords["password.done"])).toHaveCount(0);

  // The new password is the one that signs in now, in a browser that has never signed in.
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const other = await context.newPage();
  await other.goto("/examples");
  await submit(other, { username });
  await submit(other, { password: chosen });
  await expectSignedIn(other);
  await context.close();
});
