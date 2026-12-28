import type { Page } from "@playwright/test";
import { peopleWords as w } from "../../web/src/messages/people-words.ts";
import { personWords as p } from "../../web/src/messages/person-words.ts";
import { submit } from "../fixtures/keycloak.ts";
import { emailedLink, mailboxUrl, newPerson } from "../fixtures/new-person.ts";
import { expectAccessible, word } from "../fixtures/sign-in-words.ts";
import { expect, test } from "../fixtures/test.ts";
import { scan, twoStepWord, useTwoSteps } from "../fixtures/two-step.ts";

// People and access plan, 3.6: an admin needs two-step sign-in, also in a session from before they were one, and an emailed
// link doesn't get round it. set-piece-project's keycloak/init/two-step-check.mjs tries the ways round it on Keycloak alone.

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test("[3.6] a new admin's old session is refused until they set up two-step sign-in, and every sign-in then asks for the code", async ({ personPage, browser, baseURL }) => {
  test.setTimeout(240_000);
  const { username, email, password } = newPerson({ temporary: false });
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto("/organisation/people");
  await submit(page, { username });
  await submit(page, { password });
  await expect(heading(page, w["org.refused.title"])).toBeVisible();

  const alice = await personPage("alice");
  await useTwoSteps(alice, "alice");
  // `people` makes the first admin once Keycloak answers it, which can be a minute or two after the stack is up.
  await expect(async () => {
    await alice.goto("/organisation/people");
    await alice.getByRole("listitem").filter({ hasText: email }).getByRole("link").click({ timeout: 5_000 });
  }).toPass({ timeout: 120_000 });
  await alice.getByRole("button", { name: p["admin.make.open"], exact: true }).click();
  await alice.getByRole("group").getByRole("button", { name: p["admin.make.submit"], exact: true }).click();
  await expect(alice.getByText(w["people.admin"], { exact: true })).toBeVisible();

  try {
    await page.reload();
    await expect(heading(page, w["two-step.title"])).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: w["two-step.submit"] }).click();
    await submit(page, { password });
    const phone = await scan(page);
    await expect(page.getByText(twoStepWord("configureTotpMessage"))).toBeVisible();
    await expectAccessible(page);
    await submit(page, { totp: "000000" });
    await expect(page.getByText(twoStepWord("invalidTotpMessage"))).toBeVisible();
    await submit(page, { totp: await phone.code() });
    await expect(page.getByRole("listitem").filter({ hasText: email })).toBeVisible();

    // Another browser: the password is no longer enough, and with the code the page opens at once.
    const again = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
    const other = await again.newPage();
    await other.goto("/organisation/people");
    await submit(other, { username });
    await submit(other, { password });
    await expect(other.getByText(twoStepWord("loginOtpOneTime"))).toBeVisible();
    await expectAccessible(other);
    await submit(other, { otp: await phone.code() });
    await expect(other.getByRole("listitem").filter({ hasText: email })).toBeVisible();
    await again.close();

    // Someone who has the mailbox but not the phone.
    if (mailboxUrl) {
      const stolen = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
      const thief = await stolen.newPage();
      await thief.goto("/examples");
      await submit(thief, { username });
      await thief.getByRole("link", { name: word("doForgotPassword") }).click();
      await submit(thief, { username });
      await thief.goto(await emailedLink(email));
      await expect(thief.getByText(twoStepWord("loginOtpOneTime"))).toBeVisible();
      await expect(thief.locator("#password-new")).toHaveCount(0);
      await stolen.close();
    }
  } finally {
    // Leave Alice the only admin, as the other tests expect.
    await alice.getByRole("button", { name: p["admin.remove.open"], exact: true }).click();
    await alice.getByRole("group").getByRole("button", { name: p["admin.remove.submit"], exact: true }).click();
    await expect(alice.getByText(w["people.admin"], { exact: true })).toHaveCount(0);
  }
  await context.close();
});
