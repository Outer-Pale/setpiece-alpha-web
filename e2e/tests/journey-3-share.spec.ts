import type { Page } from "@playwright/test";
import { shareWords } from "../../web/src/messages/share-words.ts";
import { fill, words } from "../../web/src/messages/words.ts";
import { expect, test } from "../fixtures/test.ts";

// Journey 3 (OP-446; design/flow-share.md, steps 1 to 6): Alice shares an example with Bob, Bob reads it
// without change actions (A4), Alice removes his access and it is gone for him (A5). A6, an unreadable URL
// after one request, is in journey 1's security checks (OP-442, charter).

// The catalogue's title for `not-found-or-no-access` (design/message-catalogue.md; review X-13), copied:
// web/src/messages/catalogue.ts imports from "@/api", which this package can't resolve.
const notAvailable = "Example not available";

/** Step 1: Bob's person id, read from his Profile page in his own browser context. */
async function personId(page: Page): Promise<string> {
  await page.goto("/me");
  await expect(page.getByRole("heading", { name: words["me.heading"] })).toBeVisible();
  const id = (await page.getByTestId("person-id").textContent())?.trim() ?? "";
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  return id;
}

/** Steps 2 and 5: the owner opens Share or Remove access on the detail page and sends the id. */
async function sendPersonId(page: Page, trigger: string, submit: string, id: string, done: string): Promise<void> {
  await page.getByRole("button", { name: trigger, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(shareWords["share.field"]).fill(id);
  await dialog.getByRole("button", { name: submit, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: fill(done, { id }) })).toBeVisible();
}

/** Loads the list and waits for its read to succeed, so an absent row means absent, not loading or failed. */
async function openList(page: Page): Promise<void> {
  await page.goto("/examples");
  await expect(page.getByRole("heading", { name: words["examples.heading"], exact: true })).toBeVisible();
  // Rows end with the cap note; no rows show the empty title. An error shows neither.
  const loaded = page.getByText(words["examples.cap"]).or(page.getByRole("heading", { name: words["examples.empty.title"] }));
  await expect(loaded).toBeVisible();
}

/** Bob's list, reloaded until `check` passes: a share or revoke normally shows at once, so this polls, never sleeps. */
async function untilListShows(page: Page, check: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await openList(page);
    await check();
  }).toPass({ timeout: 15_000, intervals: [250, 500, 1000] });
}

test("[A4] [A5] a shared example is read-only for Bob, and gone once his access is removed", async ({ api, personPage }) => {
  const example = await (await api("alice")).createExample();
  const bobsOwn = await (await api("bob")).createExample();
  const bob = await personPage("bob");
  const alice = await personPage("alice");
  const bobId = await personId(bob);

  // Before the share, Bob's list does not hold it.
  await openList(bob);
  await expect(bob.getByRole("link", { name: example.name, exact: true })).toHaveCount(0);

  // Steps 2 and 3: Alice shares it; the version goes up by one.
  await alice.goto(`/examples/${example.id}`);
  await expect(alice.getByRole("heading", { name: example.name, exact: true })).toBeVisible();
  await expect(alice.getByText(words["access.owner"], { exact: true })).toBeVisible();
  await sendPersonId(alice, shareWords["share.submit"], shareWords["share.submit"], bobId, shareWords["share.done"]);
  await expect(alice.getByText(fill(words["example.version"], { version: example.version + 1 }), { exact: true })).toBeVisible();

  // Step 4 (A4): in Bob's list, marked Viewer.
  const row = bob.getByRole("listitem").filter({ has: bob.getByRole("link", { name: example.name, exact: true }) });
  await untilListShows(bob, () => expect(row).toContainText(shareWords["viewer.label"], { timeout: 1_000 }));

  // Plan 2.12: "Shared with me" keeps Alice's example and drops the one Bob owns.
  const own = bob.getByRole("link", { name: bobsOwn.name, exact: true });
  await expect(own).toBeVisible();
  await bob.getByRole("radio", { name: words["examples.filter.shared"] }).check();
  await expect(own).toHaveCount(0);
  await expect(row).toBeVisible();
  await expect(bob.getByRole("listitem").filter({ hasText: words["access.owner"] })).toHaveCount(0);

  // He opens it: name, version and Viewer, and none of the change actions, by role and name.
  await row.getByRole("link", { name: example.name, exact: true }).click();
  await expect(bob).toHaveURL(`/examples/${example.id}`);
  await expect(bob.getByRole("heading", { name: example.name, exact: true })).toBeVisible();
  await expect(bob.getByText(fill(words["example.version"], { version: example.version + 1 }), { exact: true })).toBeVisible();
  await expect(bob.getByText(shareWords["viewer.label"], { exact: true })).toBeVisible();
  for (const name of [words["action.rename"], words["action.delete"], shareWords["share.submit"], shareWords["unshare.submit"]]) {
    await expect(bob.getByRole("button", { name, exact: true }), `Bob sees "${name}"`).toHaveCount(0);
  }

  // Step 5: Alice removes his access; the version goes up by one again.
  await sendPersonId(alice, shareWords["unshare.submit"], shareWords["unshare.submit"], bobId, shareWords["unshare.done"]);
  await expect(alice.getByText(fill(words["example.version"], { version: example.version + 2 }), { exact: true })).toBeVisible();

  // Step 6 (A5): gone from Bob's next list load, and the link he had shows "Example not available".
  await untilListShows(bob, () =>
    expect(bob.getByRole("link", { name: example.name, exact: true })).toHaveCount(0, { timeout: 1_000 }),
  );
  // The detail read is never retried (A6), so reload it until the revoke has reached every check.
  await expect(async () => {
    await bob.goto(`/examples/${example.id}`);
    await expect(bob.getByRole("heading", { name: notAvailable })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 10_000, intervals: [250, 500, 1000] });
  await expect(bob.getByRole("heading", { name: example.name, exact: true })).toHaveCount(0);
});
