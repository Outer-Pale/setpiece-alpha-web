import type { Page } from "@playwright/test";
import { peopleWords as w } from "../../web/src/messages/people-words.ts";
import { personWords as p } from "../../web/src/messages/person-words.ts";
import { transferWords as t } from "../../web/src/messages/transfer-words.ts";
import { fill } from "../../web/src/messages/words.ts";
import { submit } from "../fixtures/keycloak.ts";
import { newPerson } from "../fixtures/new-person.ts";
import { expectAccessible } from "../fixtures/sign-in-words.ts";
import { expect, test } from "../fixtures/test.ts";
import { useTwoSteps } from "../fixtures/two-step.ts";

// People and access plan, 3.12: a leaver's three items move to a colleague in one action, and a partial failure names what is
// left. Alice is the admin (FIRST_ADMIN=test-dev, e2e.yml).

/** Creates an example as the person whose page it is, and answers its id. */
const create = (page: Page, name: string): Promise<string> =>
  page.evaluate(async (body) => {
    const res = await fetch("/api/v1/examples", {
      method: "POST",
      headers: { "x-setpiece-csrf": "1", "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify(body),
    });
    if (res.status !== 201) throw new Error(`create: ${res.status} ${await res.text()}`);
    return ((await res.json()) as { id: string }).id;
  }, { name });

test("[3.12] a leaver's three items move in one action, and a partial failure names what is left", async ({ api, personPage, browser, baseURL }) => {
  test.setTimeout(240_000);
  const leaver = newPerson({ temporary: false });
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const theirs = await context.newPage();
  await theirs.goto("/examples");
  await submit(theirs, { username: leaver.username });
  await submit(theirs, { password: leaver.password });
  await theirs.waitForURL("/examples");
  const names = ["A", "B", "C"].map((letter) => `${letter} ${leaver.username}`);
  const ids: string[] = [];
  for (const name of names) ids.push(await create(theirs, name));

  const bob = await api("bob");
  const admin = await personPage("alice");
  await useTwoSteps(admin, "alice");
  // The first admin is made once Keycloak answers, which can be minutes after the stack is up.
  const row = admin.getByRole("listitem").filter({ hasText: leaver.email });
  await expect(async () => {
    await admin.goto("/organisation/people");
    await expect(row).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 120_000 });
  await row.getByRole("link").click();
  await admin.getByRole("button", { name: p["deactivate.open"], exact: true }).click();
  await admin.getByRole("group").getByRole("button", { name: p["deactivate.submit"], exact: true }).click();
  await expect(admin.getByRole("button", { name: p["reactivate.open"] })).toBeVisible();

  const owned = admin.getByRole("region", { name: t["own.heading"] });
  await expect(owned.getByRole("listitem")).toHaveCount(3);
  await owned.getByRole("checkbox", { name: t["own.all"] }).check();
  await expectAccessible(admin);
  await owned.getByRole("button", { name: t["transfer.open"], exact: true }).click();
  const dialog = admin.getByRole("dialog");
  // An admin can't take them over (Harry, 28 December 2026).
  await dialog.getByLabel(t["transfer.search"]).fill("Alice Example");
  await expect(dialog.getByText(t["transfer.results.you"])).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Alice/ })).toHaveCount(0);
  await dialog.getByLabel(t["transfer.search"]).fill("Bob Example");
  await dialog.getByRole("button", { name: /^Bob Example/ }).click();
  await expectAccessible(admin);

  // One of the three can't be settled at first.
  const second = `**/api/v1/examples/${ids[1]}/transfer`;
  await admin.route(second, (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/problem+json",
      body: JSON.stringify({ type: "about:blank", title: "Unavailable", status: 503, code: "authz-unavailable", retryable: false }),
    }),
  );
  await dialog.getByRole("button", { name: t["transfer.submit"], exact: true }).click();
  await expect(dialog.getByText(fill(t["transfer.partial.title"], { done: 2, count: 3, new: "Bob Example" }))).toBeVisible();
  // Bob's own clean-up deletes them, whatever happens next.
  bob.adopt(ids[0]!);
  bob.adopt(ids[2]!);
  await expect(dialog.getByRole("listitem")).toHaveText([names[1]!]);
  await expectAccessible(admin);

  await admin.unroute(second);
  await dialog.getByRole("button", { name: t["transfer.retry"] }).click();
  await expect(dialog.getByText(fill(t["transfer.done.many"], { new: "Bob Example", done: 3 }))).toBeVisible();
  bob.adopt(ids[1]!);
  await dialog.getByRole("button", { name: t["transfer.close"] }).click();
  await expect(owned.getByText(t["own.none"])).toBeVisible();

  // The new owner's access can arrive a moment after the answer.
  for (const id of ids) await expect.poll(async () => (await bob.getExample(id)).status).toBe(200);
  await admin.getByRole("link", { name: p["person.back"] }).click();
  await expect(row).toContainText(w["status.deactivated"]);
  await context.close();
});
