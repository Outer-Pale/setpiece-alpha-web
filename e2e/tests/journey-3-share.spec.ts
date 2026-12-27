import type { Page } from "@playwright/test";
import { shareWords } from "../../web/src/messages/share-words.ts";
import { fill, words } from "../../web/src/messages/words.ts";
import { expect, test } from "../fixtures/test.ts";

// Journey 3 (OP-446; design/share-by-name.md and design/flow-share.md; plan 2.11): Alice finds Bob by name and
// shares an example with him, Bob reads it without change actions (A4), Alice removes his access from the list
// of who has it and it is gone for him (A5). A6, an unreadable URL
// after one request, is in journey 1's security checks (OP-442, charter).

// The catalogue's title for `not-found-or-no-access` (design/message-catalogue.md; review X-13), copied:
// web/src/messages/catalogue.ts imports from "@/api", which this package can't resolve.
const notAvailable = "Example not available";

// The test people of set-piece-project's keycloak/realm.test.json.
const BOB = "Bob Example";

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

  // Before the share, Bob's list does not hold it.
  await openList(bob);
  await expect(bob.getByRole("link", { name: example.name, exact: true })).toHaveCount(0);

  // Alice finds Bob by name and shares it: he shows in the list of who has access, and the version goes up by one.
  await alice.goto(`/examples/${example.id}`);
  await expect(alice.getByRole("heading", { name: example.name, exact: true })).toBeVisible();
  await expect(alice.getByText(words["access.owner"], { exact: true })).toBeVisible();
  await alice.getByRole("button", { name: shareWords["share.submit"], exact: true }).click();
  const dialog = alice.getByRole("dialog", { name: shareWords["share.heading"] });
  const access = dialog.getByRole("region", { name: shareWords["holders.heading"] });
  await expect(access.getByText(shareWords["holders.none"])).toBeVisible();
  await expect(access.getByRole("listitem")).toHaveText([/^Alice Example \(you\).*Owner$/]);
  await dialog.getByLabel(shareWords["share.search"]).fill("bob");
  await dialog.getByRole("button", { name: BOB }).click();
  await dialog.getByRole("button", { name: shareWords["share.submit"], exact: true }).click();
  await expect(dialog.getByRole("status").filter({ hasText: fill(shareWords["share.done"], { person: BOB }) })).toBeVisible();
  const bobsRow = access.getByRole("listitem").filter({ hasText: BOB });
  await expect(bobsRow).toContainText(shareWords["viewer.label"]);
  await dialog.getByRole("button", { name: shareWords["share.close"], exact: true }).click();
  await expect(alice.getByText(fill(words["example.version"], { version: example.version + 1 }), { exact: true })).toBeVisible();

  // A4: in Bob's list, marked Viewer.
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
  for (const name of [words["action.rename"], words["action.delete"], shareWords["share.submit"]]) {
    await expect(bob.getByRole("button", { name, exact: true }), `Bob sees "${name}"`).toHaveCount(0);
  }

  // Alice removes his access from his row; he leaves the list and the version goes up by one again.
  await alice.getByRole("button", { name: shareWords["share.submit"], exact: true }).click();
  await bobsRow.getByRole("button", { name: fill(shareWords["holders.remove.label"], { person: BOB }) }).click();
  await expect(bobsRow).toContainText(fill(shareWords["unshare.ask"], { person: BOB }));
  await bobsRow.getByRole("button", { name: shareWords["unshare.submit"], exact: true }).click();
  await expect(dialog.getByRole("status").filter({ hasText: fill(shareWords["unshare.done"], { person: BOB }) })).toBeVisible();
  await expect(bobsRow).toHaveCount(0);
  await expect(access.getByText(shareWords["holders.none"])).toBeVisible();
  await dialog.getByRole("button", { name: shareWords["share.close"], exact: true }).click();
  await expect(alice.getByText(fill(words["example.version"], { version: example.version + 2 }), { exact: true })).toBeVisible();

  // A5: gone from Bob's next list load, and the link he had shows "Example not available".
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
