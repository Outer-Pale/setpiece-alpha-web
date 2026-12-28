import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { peopleWords as w } from "../../web/src/messages/people-words.ts";
import { personWords as p } from "../../web/src/messages/person-words.ts";
import { fill, words } from "../../web/src/messages/words.ts";
import { newEmail } from "../fixtures/invites.ts";
import { submit } from "../fixtures/keycloak.ts";
import { emailedLink, mailboxUrl, newPerson } from "../fixtures/new-person.ts";
import { expectAccessible, word } from "../fixtures/sign-in-words.ts";
import { expect, test } from "../fixtures/test.ts";
import { scan, useTwoSteps } from "../fixtures/two-step.ts";

// People and access plan, 3.9: an admin takes one person from invite to deactivated on the person page. Alice is the admin
// (FIRST_ADMIN=test-dev, e2e.yml).

/** Opens People as an admin. The first admin is made once Keycloak answers, which can be minutes after the stack is up. */
async function openPeople(page: Page): Promise<void> {
  await expect(async () => {
    await page.goto("/organisation/people");
    await expect(page.getByRole("button", { name: w["invite.open"] })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("listitem").first()).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 120_000 });
}

async function openPerson(page: Page, email: string, heading: string): Promise<void> {
  await page.getByRole("listitem").filter({ hasText: email }).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
}

/** Asks for a change, checks the question, and confirms it. */
async function change(page: Page, open: string, ask: string, confirm: string): Promise<void> {
  await page.getByRole("button", { name: open, exact: true }).click();
  const question = page.getByRole("group", { name: ask });
  await expect(question.getByRole("button", { name: w["ask.keep"] })).toBeFocused();
  await expectAccessible(page);
  await question.getByRole("button", { name: confirm, exact: true }).click();
}

const status = (page: Page) => page.getByRole("definition").last();

test("[3.9] an admin takes one person from invite to deactivated", async ({ personPage, browser, baseURL }) => {
  test.skip(!mailboxUrl, "needs a mailbox (MAILBOX_URL, see e2e.yml)");
  test.setTimeout(240_000);
  const admin = await personPage("alice");
  await useTwoSteps(admin, "alice");
  await openPeople(admin);

  // Invited: in the list, with no page to open yet.
  const email = newEmail();
  // A name of its own: other tests leave people behind, and two people with one name get their email in the heading.
  const lastName = `Leaver${email.replace(/\D/g, "").replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)]!)}${email.replace(/[^a-f]/g, "")}`;
  const person = `Sam ${lastName}`;
  await admin.getByRole("button", { name: w["invite.open"] }).click();
  const dialog = admin.getByRole("dialog", { name: w["invite.heading"] });
  await dialog.getByLabel(w["invite.first"]).fill("Sam");
  await dialog.getByLabel(w["invite.last"]).fill(lastName);
  await dialog.getByLabel(w["invite.email"]).fill(email);
  await dialog.getByRole("button", { name: w["invite.submit"] }).click();
  await expect(dialog.getByText(fill(w["invite.done"], { email }))).toBeVisible();
  await dialog.getByRole("button", { name: w["invite.close"] }).click();
  const row = admin.getByRole("listitem").filter({ hasText: email });
  await expect(row).toContainText(w["status.invited"]);
  await expect(row.getByRole("link")).toHaveCount(0);

  // Joined.
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const theirs = await context.newPage();
  const password = randomUUID();
  await theirs.goto(await emailedLink(email));
  await submit(theirs, { password, "password-confirm": password, firstName: "Sam", lastName });
  await theirs.waitForURL("/");
  await expect(theirs.getByTestId("person-name")).toHaveText(person);

  // Active.
  await openPeople(admin);
  await expect(row).toContainText(w["status.active"]);
  await openPerson(admin, email, person);
  await expect(status(admin)).toHaveText(w["status.active"]);
  await expectAccessible(admin);

  await change(admin, p["reset.open"], fill(p["reset.ask"], { person }), p["reset.submit"]);
  await expect(admin.getByText(fill(p["reset.done"], { email }))).toBeVisible();
  await emailedLink(email, 2);

  await change(admin, p["admin.make.open"], fill(p["admin.make.ask"], { person }), p["admin.make.submit"]);
  await expect(admin.getByText(fill(p["admin.make.done"], { person }))).toBeVisible();
  await expect(admin.getByText(w["people.admin"], { exact: true })).toBeVisible();
  await change(admin, p["admin.remove.open"], fill(p["admin.remove.ask"], { person }), p["admin.remove.submit"]);
  await expect(admin.getByText(fill(p["admin.remove.done"], { person }))).toBeVisible();
  await expect(admin.getByText(w["people.admin"], { exact: true })).toHaveCount(0);

  // Deactivated: the page says so, and so do the list, a new invite and the sign-in page.
  await change(admin, p["deactivate.open"], fill(p["deactivate.ask"], { person }), p["deactivate.submit"]);
  await expect(admin.getByText(fill(p["deactivate.done"], { person }))).toBeVisible();
  await expect(status(admin)).toHaveText(w["status.deactivated"]);
  await expect(admin.getByRole("button", { name: p["reactivate.open"] })).toBeVisible();
  await expect(admin.getByRole("button", { name: p["deactivate.open"], exact: true })).toHaveCount(0);
  await expectAccessible(admin);

  await admin.getByRole("link", { name: p["person.back"] }).click();
  await expect(row).toContainText(w["status.deactivated"]);
  await admin.getByRole("button", { name: w["invite.open"] }).click();
  await dialog.getByLabel(w["invite.first"]).fill("Sam");
  await dialog.getByLabel(w["invite.last"]).fill("Again");
  await dialog.getByLabel(w["invite.email"]).fill(email);
  await dialog.getByRole("button", { name: w["invite.submit"] }).click();
  await expect(dialog.getByText(w["invite.deactivated.body"])).toBeVisible();
  await dialog.getByRole("link", { name: w["invite.view"] }).click();
  await expect(admin.getByRole("heading", { level: 1, name: person })).toBeVisible();

  const again = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const visitor = await again.newPage();
  await visitor.goto("/examples");
  // Keycloak refuses an account that is turned off on its username alone.
  await submit(visitor, { username: email });
  await expect(visitor.getByText(word("accountDisabledMessage"))).toBeVisible();
  await again.close();
  await context.close();
});

test("[3.9] an admin who deactivates themselves lands on Signed out, and Alice is then the only admin", async ({ personPage, browser, baseURL }) => {
  test.setTimeout(180_000);
  const { username, email, password } = newPerson({ temporary: false });
  const alice = await personPage("alice");
  await useTwoSteps(alice, "alice");
  await openPeople(alice);
  // Every person these tests make is New Person, so the heading has the email too.
  await alice.getByRole("listitem").filter({ hasText: email }).getByRole("link").click();
  await alice.getByRole("button", { name: p["admin.make.open"], exact: true }).click();
  await alice.getByRole("group").getByRole("button", { name: p["admin.make.submit"], exact: true }).click();
  await expect(alice.getByText(w["people.admin"], { exact: true })).toBeVisible();

  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto("/organisation/people");
  await submit(page, { username });
  await submit(page, { password });
  await page.waitForURL("/organisation/people");
  // The role can take a moment to work. A new admin then sets up two-step sign-in first (plan 3.6).
  const setUp = page.getByRole("button", { name: w["two-step.submit"] });
  await expect(async () => {
    await page.goto("/organisation/people");
    await expect(setUp).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await setUp.click();
  await submit(page, { password });
  await submit(page, { totp: await (await scan(page)).code() });
  await page.getByRole("listitem").filter({ hasText: email }).getByRole("link").click();
  await expect(page.getByRole("button", { name: p["reset.open"] })).toHaveCount(0);
  await change(page, p["deactivate.open"], p["deactivate.ask.self"], p["deactivate.submit"]);
  await page.waitForURL("/signed-out");
  await expect(page.getByRole("heading", { level: 1, name: words["signed-out.heading"] })).toBeVisible();
  await context.close();

  await openPeople(alice);
  await openPerson(alice, "test-dev@example.test", "Alice Example");
  await expect(alice.getByText(p["last-admin.note"])).toBeVisible();
  await expect(alice.getByRole("button", { name: p["deactivate.open"], exact: true })).toHaveCount(0);
});
