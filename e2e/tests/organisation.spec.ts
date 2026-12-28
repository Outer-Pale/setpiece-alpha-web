import type { Page } from "@playwright/test";
import { peopleWords as w } from "../../web/src/messages/people-words.ts";
import { fill, words } from "../../web/src/messages/words.ts";
import { newEmail } from "../fixtures/invites.ts";
import { emailedLink, mailboxUrl } from "../fixtures/new-person.ts";
import { expectAccessible } from "../fixtures/sign-in-words.ts";
import { expect, test } from "../fixtures/test.ts";
import { useTwoSteps } from "../fixtures/two-step.ts";

// People and access plan, 3.8: an admin invites people from Organisation settings, and nobody else can open it. Alice is
// the admin, because the stack starts with FIRST_ADMIN=test-dev (e2e.yml).

const joinForm = (page: Page) => page.locator("#kc-register-form");
const row = (page: Page, email: string) => page.getByRole("listitem").filter({ hasText: email });

async function openMenu(page: Page): Promise<void> {
  await page.getByTestId("person-name").click();
  await expect(page.getByRole("menuitem", { name: words["menu.profile"] })).toBeVisible();
}

test("[3.8] an admin invites two people and sees both as Invited, then sends one again and cancels the other", async ({ personPage, browser }) => {
  test.skip(!mailboxUrl, "needs a mailbox (MAILBOX_URL, see e2e.yml)");
  test.setTimeout(180_000);
  const page = await personPage("alice");
  await useTwoSteps(page, "alice");
  // `people` makes the first admin once Keycloak answers it, which can be a minute or two after the stack is up.
  await expect(async () => {
    await page.goto("/");
    await openMenu(page);
    await expect(page.getByRole("menuitem", { name: w["org.menu"] })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 120_000 });
  await page.getByRole("menuitem", { name: w["org.menu"] }).click();
  await page.waitForURL("/organisation/people");
  await expect(page.getByRole("heading", { level: 1, name: w["org.heading"] })).toBeVisible();
  await expect(row(page, "test-dev-2@example.test")).toContainText(w["status.active"]);
  await expectAccessible(page);

  const dialog = page.getByRole("dialog", { name: w["invite.heading"] });
  const [first, second] = [newEmail(), newEmail()];
  await page.getByRole("button", { name: w["invite.open"] }).click();
  for (const [name, email] of [["First", first], ["Second", second]] as const) {
    await dialog.getByLabel(w["invite.first"]).fill(name);
    await dialog.getByLabel(w["invite.last"]).fill("Invited");
    await dialog.getByLabel(w["invite.email"]).fill(email);
    await dialog.getByRole("button", { name: w["invite.submit"] }).click();
    await expect(dialog.getByText(fill(w["invite.done"], { email }))).toBeVisible();
  }
  await expectAccessible(page);

  // Someone who is here already is refused by the real service, in the flow's words.
  await dialog.getByLabel(w["invite.first"]).fill("Bob");
  await dialog.getByLabel(w["invite.last"]).fill("Again");
  await dialog.getByLabel(w["invite.email"]).fill("Test-Dev-2@example.test");
  await dialog.getByRole("button", { name: w["invite.submit"] }).click();
  await expect(dialog.getByText(w["invite.exists.body"])).toBeVisible();
  await dialog.getByRole("button", { name: w["invite.close"] }).click();

  await expect(row(page, first)).toContainText(w["status.invited"]);
  await expect(row(page, second)).toContainText(w["status.invited"]);
  const [old, cancelled] = [await emailedLink(first), await emailedLink(second)];

  await row(page, first).getByRole("button", { name: fill(w["resend.label"], { person: "First Invited" }) }).click();
  await expect(page.getByText(fill(w["resend.done"], { email: first }))).toBeVisible();
  await expect(row(page, first)).toContainText(w["status.invited"]);

  await row(page, second).getByRole("button", { name: fill(w["cancel.label"], { person: "Second Invited" }) }).click();
  await expect(page.getByRole("button", { name: w["ask.keep"] })).toBeFocused();
  await expectAccessible(page);
  await page.getByRole("button", { name: w["cancel.submit"], exact: true }).click();
  await expect(page.getByText(fill(w["cancel.done"], { person: "Second Invited" }))).toBeVisible();
  await expect(row(page, second)).toHaveCount(0);

  // What the page said is what the links do, in a browser nobody has signed in to.
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const visitor = await context.newPage();
  for (const link of [old, cancelled]) expect((await visitor.goto(link))?.status()).toBe(400);
  await visitor.goto(await emailedLink(first, 2));
  await expect(joinForm(visitor)).toBeVisible();
  await context.close();

  // Leave the list as it was for the next browser.
  await row(page, first).getByRole("button", { name: fill(w["cancel.label"], { person: "First Invited" }) }).click();
  await page.getByRole("button", { name: w["cancel.submit"], exact: true }).click();
  await expect(row(page, first)).toHaveCount(0);
});

test("[3.8] a member never sees the menu item, and the address tells them only admins can open it", async ({ personPage }) => {
  const page = await personPage("bob");
  // The landing page asks too; its answer must not be the one read below.
  await page.waitForLoadState("networkidle");
  const asked = page.waitForResponse("**/api/v1/people/me");
  await page.goto("/organisation");
  expect(await (await asked).json()).toEqual({ admin: false });
  await page.waitForURL("/organisation/people");
  await expect(page.getByRole("heading", { level: 1, name: w["org.refused.title"] })).toBeVisible();
  await expect(page.getByRole("button", { name: w["invite.open"] })).toHaveCount(0);
  await expectAccessible(page);
  await openMenu(page);
  await expect(page.getByRole("menuitem", { name: w["org.menu"] })).toHaveCount(0);
});
