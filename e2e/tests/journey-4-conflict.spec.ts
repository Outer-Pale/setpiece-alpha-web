import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test.ts";
import type { Example } from "../fixtures/api.ts";

// Journey 4 (OP-445, A2): Alice has one example open in two tabs and renames it in both. The second save is
// stale, so it shows the conflict with the current name and keeps her edit; she applies it and it saves.
// Words are design/flow-conflict.md's (C1, C2) and design/screens.md's, as web shows them.

async function version(page: Page, id: string): Promise<number> {
  const res = await page.request.get(`/api/v1/examples/${id}`, { headers: { "x-setpiece-csrf": "1" } });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as Example).version;
}

async function openRename(page: Page) {
  await page.getByRole("button", { name: "Rename" }).click();
  return page.getByRole("dialog", { name: "Rename this example" });
}

test("[A2] a stale rename in a second tab shows the conflict, keeps the edit, and saves when reapplied", async ({
  api,
  personPage,
}) => {
  const alice = await api("alice");
  const tag = randomUUID().slice(0, 8);
  const example = await alice.createExample(`e2e ${tag}`);
  const first = await personPage("alice");
  // The second tab shares the first one's browser context, so its session cookie too.
  const second = await first.context().newPage();
  for (const tab of [first, second]) {
    await tab.goto(`/examples/${example.id}`);
    await expect(tab.getByText(`Version ${example.version}`, { exact: true })).toBeVisible();
  }
  const started = example.version;

  // Both tabs open Rename on the version they read; the first saves.
  const inFirst = await openRename(first);
  const inSecond = await openRename(second);
  const firstName = `e2e ${tag} first`;
  const secondName = `e2e ${tag} second`;
  await inFirst.getByLabel("Name").fill(firstName);
  await inFirst.getByRole("button", { name: "Save" }).click();
  await expect(inFirst).toBeHidden();
  await expect(first.getByRole("heading", { level: 1, name: firstName })).toBeVisible();
  const afterFirst = await version(first, example.id);
  expect(afterFirst).toBeGreaterThan(started);

  // The second saves on the old version: the conflict, with the current name and version, and her edit kept.
  await inSecond.getByLabel("Name").fill(secondName);
  await inSecond.getByRole("button", { name: "Save" }).click();
  await expect(inSecond.getByRole("alert")).toContainText("This example changed");
  await expect(inSecond.getByRole("alert")).toContainText(
    `It changed after you started. It is now called "${firstName}", version ${afterFirst}.`,
  );
  await expect(inSecond.getByLabel("Your change")).toHaveValue(secondName);

  // She applies her change: it saves, at a version above both tabs' start.
  await inSecond.getByRole("button", { name: "Apply my change" }).click();
  await expect(inSecond).toBeHidden();
  await expect(second.getByRole("heading", { level: 1, name: secondName })).toBeVisible();
  const final = await version(second, example.id);
  expect(final).toBeGreaterThan(afterFirst);
  expect(final).toBeGreaterThan(started);
  await expect(second.getByText(`Version ${final}`, { exact: true })).toBeVisible();
});
