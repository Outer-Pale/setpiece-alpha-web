import { checkA11y, expect, test } from "../fixtures/test.ts";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";

// OP-444: journey 2 (create, rename, delete) and sharing by name (plan 2.11) with the keyboard only, and axe (AN-09, warnings) on every page
// and dialog the alpha has. Sign-in fills Keycloak's own form; everything after it is keys.

/** Presses Tab until the target has focus, as a keyboard user would; fails if it never comes. */
async function tabTo(page: Page, target: Locator, max = 40): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Tab never reached ${target.toString()} in ${max} presses`);
}

/** The focused element shows it: it matches :focus-visible and draws an outline or a ring (box-shadow). */
async function expectVisibleFocus(target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  const shown = await target.evaluate((el) => {
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
    return el.matches(":focus-visible") && (outline || style.boxShadow !== "none");
  });
  expect(shown, `no visible focus on ${target.toString()}`).toBe(true);
}

/**
 * Waits for the open dialog's fade and zoom to end: axe reads colours mid-animation as low contrast. A cancelled
 * animation rejects `finished` with AbortError; it has stopped all the same, so that counts as ended.
 */
async function settled(page: Page): Promise<void> {
  await page
    .getByRole("dialog")
    .evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))).then(() => undefined),
    );
}

test("[OP-444] journey 2: create, rename and delete with the keyboard only", async ({ personPage, api }) => {
  const page = await personPage("alice");
  const cleanup = await api("alice");
  const name = `kbd ${Date.now()}`;
  const renamed = `${name} renamed`;

  await page.goto("/examples");
  await expect(page.getByRole("heading", { level: 1, name: "Examples" })).toBeVisible();

  // Create: the dialog opens on Enter with focus in the Name field, and Enter in the field saves.
  const create = page.getByRole("button", { name: "Create", exact: true });
  await tabTo(page, create);
  await expectVisibleFocus(create);
  await page.keyboard.press("Enter");
  const createDialog = page.getByRole("dialog", { name: "Create an example" });
  await expect(createDialog.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
  // Adopt as soon as the example exists, so a later failure still deletes it.
  await page.waitForURL(/\/examples\/[^/]+$/);
  cleanup.adopt(page.url().split("/").pop()!);
  // OP-457: focus lands on the new example's heading, and the title names it.
  await expect(page.getByRole("heading", { level: 1, name })).toBeFocused();
  await expect(page).toHaveTitle(`${name} · Setpiece alpha`);

  // Rename: Escape closes the dialog and gives focus back to its button; then rename for real.
  const rename = page.getByRole("button", { name: "Rename" });
  await tabTo(page, rename);
  await expectVisibleFocus(rename);
  await page.keyboard.press("Enter");
  const renameDialog = page.getByRole("dialog", { name: "Rename this example" });
  await expect(renameDialog.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(renameDialog).toBeHidden();
  await expect(rename).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(renameDialog.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(renamed);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: renamed })).toBeVisible();
  await expect(renameDialog).toBeHidden();

  // Delete: Tab stays inside the confirmation (focus trap), and the Delete button there deletes.
  const remove = page.getByRole("button", { name: "Delete" });
  await tabTo(page, remove);
  await page.keyboard.press("Enter");
  const deleteDialog = page.getByRole("dialog", { name: "Delete this example?" });
  await expect(deleteDialog).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    expect(await deleteDialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  const confirm = deleteDialog.getByRole("button", { name: "Delete" });
  await tabTo(page, confirm, 4);
  await expectVisibleFocus(confirm);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/examples$/);
  // OP-457: back on the list, focus is on its heading.
  await expect(page.getByRole("heading", { level: 1, name: "Examples" })).toBeFocused();
  await expect(page).toHaveTitle("Examples · Setpiece alpha");
  await expect(page.getByRole("link", { name: renamed })).toHaveCount(0);
});

test("[plan 2.11] share with Bob by name, see him listed and remove him, with the keyboard only", async ({ personPage, api }) => {
  const example = await (await api("alice")).createExample();
  const page = await personPage("alice");
  await page.goto(`/examples/${example.id}`);
  await expect(page.getByRole("heading", { level: 1, name: example.name })).toBeVisible();

  // The dialog opens on Enter with the focus in the search field.
  const share = page.getByRole("button", { name: "Share", exact: true });
  await tabTo(page, share);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Share this example" });
  const field = dialog.getByLabel("Find a colleague");
  await expect(field).toBeFocused();

  // Search, Tab to the result, choose it with Enter: the focus goes back to the field, where Enter shares.
  await page.keyboard.type("bob");
  const result = dialog.getByRole("button", { name: "Bob Example" });
  await expect(result).toBeVisible();
  await tabTo(page, result, 4);
  await expectVisibleFocus(result);
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Bob Example");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status").filter({ hasText: "Shared with Bob Example." })).toBeVisible();
  await expect(field).toBeFocused();
  const row = dialog.getByRole("listitem").filter({ hasText: "Bob Example" });
  await expect(row).toContainText("Viewer");

  // Remove asks first, with the focus on the choice that keeps the access, which gives it back to Remove.
  const remove = row.getByRole("button", { name: "Remove Bob Example's access" });
  await tabTo(page, remove, 6);
  await expectVisibleFocus(remove);
  await page.keyboard.press("Enter");
  await expectVisibleFocus(row.getByRole("button", { name: "Keep access" }));
  await page.keyboard.press("Enter");
  await expect(remove).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row.getByRole("button", { name: "Keep access" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expectVisibleFocus(row.getByRole("button", { name: "Remove access" }));
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status").filter({ hasText: "Bob Example no longer has access." })).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(dialog.getByRole("heading", { name: "Who has access" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(share).toBeFocused();
});

test("[OP-458] the first Tab reaches the skip link, Enter moves focus to the page, and axe finds no region or bypass", async ({ personPage }) => {
  const page = await personPage("alice");
  for (const path of ["/", "/examples", "/me"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expectVisibleFocus(skip);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    const { violations } = await new AxeBuilder({ page }).withRules(["region", "bypass"]).analyze();
    expect(violations.map((v) => v.id), path).toEqual([]);
  }
});

test("[AN-09] axe on every page and dialog", async ({ personPage, api }) => {
  const alice = await api("alice");
  const example = await alice.createExample();
  const page = await personPage("alice");

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await checkA11y(page);

  await page.goto("/examples");
  await expect(page.getByRole("link", { name: example.name })).toBeVisible();
  await checkA11y(page);

  // Plan 2.12: the filter's other choice.
  await page.getByRole("radio", { name: "Shared with me" }).check();
  await expect(page.getByRole("link", { name: example.name })).toHaveCount(0);
  await checkA11y(page);

  await page.getByRole("button", { name: "Create", exact: true }).click();
  const createDialog = page.getByRole("dialog", { name: "Create an example" });
  await createDialog.getByRole("button", { name: "Create" }).click();
  await expect(createDialog.getByText("Enter a name.")).toBeVisible();
  await settled(page);
  await checkA11y(page);
  await page.keyboard.press("Escape");

  await page.goto(`/examples/${example.id}`);
  await expect(page.getByRole("heading", { level: 1, name: example.name })).toBeVisible();
  await checkA11y(page);
  for (const [button, dialog] of [
    ["Rename", "Rename this example"],
    ["Delete", "Delete this example?"],
  ] as const) {
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await settled(page);
    await checkA11y(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  }
  // The Share dialog: the list, nobody chosen, results, nobody found, and the question before a removal.
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("dialog", { name: "Share this example" });
  await expect(share.getByText("Nobody else has access.")).toBeVisible();
  await settled(page);
  await checkA11y(page);
  await share.getByRole("button", { name: "Share", exact: true }).click();
  await expect(share.getByText("Choose a person from the results.")).toBeVisible();
  await checkA11y(page);
  await share.getByLabel("Find a colleague").fill("example");
  await expect(share.getByRole("button", { name: "Bob Example" })).toBeVisible();
  await checkA11y(page);
  await share.getByLabel("Find a colleague").fill("nobody by this name");
  await expect(share.getByText('Nobody found for "nobody by this name"')).toBeVisible();
  await checkA11y(page);
  await share.getByLabel("Find a colleague").fill("bob");
  await share.getByRole("button", { name: "Bob Example" }).click();
  await share.getByRole("button", { name: "Share", exact: true }).click();
  await share.getByRole("button", { name: "Remove Bob Example's access" }).click();
  await expect(share.getByRole("button", { name: "Keep access" })).toBeVisible();
  await checkA11y(page);
  await page.keyboard.press("Escape");

  await page.goto("/me");
  await expect(page.getByTestId("person-id")).toBeVisible();
  await checkA11y(page);

  await page.goto("/examples/00000000-0000-7000-8000-000000000000");
  await expect(page.getByRole("heading", { level: 1, name: "Example not available" })).toBeVisible();
  await checkA11y(page);

  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { level: 1, name: "Not found" })).toBeVisible();
  await checkA11y(page);

  await page.goto("/signed-out");
  await expect(page.getByRole("heading", { level: 1, name: "You are signed out" })).toBeVisible();
  await checkA11y(page);
});
