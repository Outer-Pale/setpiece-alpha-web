import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { cancel, invite, inviteForASecond, newEmail, resend } from "../fixtures/invites.ts";
import { submit } from "../fixtures/keycloak.ts";
import { mailboxUrl } from "../fixtures/new-person.ts";
import { expectAccessible } from "../fixtures/sign-in-words.ts";
import { expect, test } from "../fixtures/test.ts";

// People and access plan, 3.3: an emailed invite brings a new person into the app, and stops working once it is used,
// cancelled, replaced or too old. The page's words are still Keycloak's own, so only its form is checked.

test.skip(!mailboxUrl, "needs a mailbox (MAILBOX_URL, see e2e.yml)");
test.describe.configure({ timeout: 60_000 }); // each invite is several slow commands in Keycloak's container, and an email

const form = (page: Page) => page.locator("#kc-register-form");

function account() {
  const password = randomUUID();
  const username = `invited-${randomUUID().slice(0, 8)}`;
  return { username, password, "password-confirm": password, firstName: "Invited", lastName: "Person" };
}

async function expectOpens(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await expect(form(page)).toBeVisible();
}

async function expectStopped(page: Page, link: string, why: string): Promise<void> {
  const answer = await page.goto(link);
  expect(answer?.status(), why).toBe(400);
  await expect(form(page), why).toHaveCount(0);
}

test("[3.3] an invited person goes from the email to a password to the app's home page", async ({ page, browser, baseURL }) => {
  const email = newEmail();
  const link = await invite(email);
  await expectOpens(page, link);
  await expect(page.locator("#email")).toHaveValue(email);
  await expectAccessible(page);
  const person = account();
  await submit(page, person);

  await page.waitForURL("/");
  await expect(page.getByRole("heading", { level: 1, name: "Welcome to the Setpiece alpha" })).toBeVisible();
  await expect(page.getByTestId("person-name")).toHaveText("Invited Person");
  // Only someone in the organisation gets the list; anyone else is told their account isn't set up.
  await page.goto("/examples");
  await expect(page.getByRole("heading", { level: 1, name: "Examples" })).toBeVisible();

  // A browser that has never signed in: the link is used up, and the password they chose works.
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const other = await context.newPage();
  await expectStopped(other, link, "used");
  await other.goto("/examples");
  await submit(other, { username: person.username });
  await submit(other, { password: person.password });
  await other.waitForURL("/examples");
  await expect(other.getByTestId("person-name")).toHaveText("Invited Person");
  await context.close();
});

test("[3.3] a resent invite replaces the old link, and a cancelled one stops, even with its page open", async ({ page }) => {
  const email = newEmail();
  const first = await invite(email);
  await expectOpens(page, first);
  const second = await resend(email);
  await expectStopped(page, first, "replaced");
  await expectOpens(page, second);

  cancel(email);
  await submit(page, account());
  await expect(page.getByText("The invitation has expired or is no longer valid.")).toBeVisible();
  await expectStopped(page, second, "cancelled");
});

test("[3.3] an invite past its time stops working", async ({ page }) => {
  const link = await inviteForASecond(newEmail());
  await page.waitForTimeout(2000);
  await expectStopped(page, link, "expired");
});
