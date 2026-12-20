import { randomUUID } from "node:crypto";
import type { Page, Request } from "@playwright/test";
import { expect, test } from "../fixtures/test.ts";
import type { Example } from "../fixtures/api.ts";

// Journey 2 (OP-445): Alice makes, renames and deletes an example (A1), and one click makes one example even
// after a double-click or a dropped response and a retry (A3). Words are design/screens.md's, as web shows them.

const csrf = { "x-setpiece-csrf": "1" };

/** The examples Alice can read with this name, through the helper as the browser reads them (`GET /api/v1/examples`). */
async function named(page: Page, name: string): Promise<Example[]> {
  const res = await page.request.get("/api/v1/examples", { headers: csrf });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as Example[]).filter((e) => e.name === name);
}

/** Opens the create dialog on the list and types a name. */
async function startCreate(page: Page, name: string) {
  await page.getByRole("button", { name: "Create" }).click();
  const dialog = page.getByRole("dialog", { name: "Create an example" });
  await dialog.getByLabel("Name").fill(name);
  return dialog;
}

const runName = () => `e2e ${randomUUID().slice(0, 8)}`;

test.describe("journey 2: change a record", () => {
  // Whatever a test made through the UI is deleted by name afterwards, through the set-up API.
  let made: string[] = [];
  test.afterEach(async ({ api }) => {
    const alice = await api("alice");
    for (const e of await alice.listExamples()) if (made.includes(e.name)) await alice.deleteExample(e.id);
    made = [];
  });

  test("[A1] Alice creates an example, reloads, it is listed; she renames and deletes it", async ({ personPage }) => {
    const page = await personPage("alice");
    const [a, b] = [runName(), runName()];
    made.push(a, b);
    await page.goto("/examples");
    const dialog = await startCreate(page, a);
    await dialog.getByRole("button", { name: "Create" }).click();
    await page.waitForURL(/\/examples\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name: a })).toBeVisible();

    // Still signed in after a reload, and listed.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: a })).toBeVisible();
    const detail = page.url();
    await page.goto("/examples");
    await expect(page.getByRole("link", { name: a, exact: true })).toBeVisible();
    await page.getByRole("link", { name: a, exact: true }).click();
    await page.waitForURL(detail);

    // Rename, then reload: still the new name.
    await page.getByRole("button", { name: "Rename" }).click();
    const rename = page.getByRole("dialog", { name: "Rename this example" });
    await rename.getByLabel("Name").fill(b);
    await rename.getByRole("button", { name: "Save" }).click();
    await expect(rename).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: b })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: b })).toBeVisible();

    // Delete with its confirm step, ending on the list without it.
    await page.getByRole("button", { name: "Delete" }).click();
    const remove = page.getByRole("dialog", { name: "Delete this example?" });
    await remove.getByRole("button", { name: "Delete" }).click();
    await page.waitForURL(/\/examples$/);
    await expect(page.getByRole("heading", { level: 1, name: "Examples" })).toBeVisible();
    await expect(page.getByRole("link", { name: b, exact: true })).toHaveCount(0);
    expect(await named(page, a)).toHaveLength(0);
    expect(await named(page, b)).toHaveLength(0);
  });

  test("[A3] a double-click on Create makes one example", async ({ personPage }) => {
    const page = await personPage("alice");
    const name = runName();
    made.push(name);
    await page.goto("/examples");
    const posts: Request[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && new URL(r.url()).pathname === "/api/v1/examples") posts.push(r);
    });
    const dialog = await startCreate(page, name);
    await dialog.getByRole("button", { name: "Create" }).dblclick();
    await page.waitForURL(/\/examples\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    expect(posts, "a double-click sent more than one create").toHaveLength(1);
    expect(await named(page, name)).toHaveLength(1);
  });

  test("[A3] a create whose response is lost, then retried, makes one example", async ({ personPage }) => {
    const page = await personPage("alice");
    const name = runName();
    made.push(name);
    await page.goto("/examples");

    // Every create reaches sample (route.fetch) and then loses its answer (route.abort), until the app has
    // used its own retries (OP-428: at most 3) and offers Try again. Then answers go through.
    const keys: string[] = [];
    const dropped: number[] = [];
    let drop = true;
    await page.route("**/api/v1/examples", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      keys.push(route.request().headers()["idempotency-key"] ?? "");
      const response = await route.fetch();
      if (drop) {
        // Asserted after the handler: a throw here would leave the request hanging.
        dropped.push(response.status());
        return route.abort("connectionreset");
      }
      return route.fulfill({ response });
    });

    const dialog = await startCreate(page, name);
    await dialog.getByRole("button", { name: "Create" }).click();
    const retry = dialog.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByLabel("Name")).toHaveValue(name);
    expect(dropped.length, "the create was not sent").toBeGreaterThan(0);
    expect(dropped, "every dropped create reached sample and was stored").toEqual(dropped.map(() => 201));

    drop = false;
    await retry.click();
    await page.waitForURL(/\/examples\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    expect(new Set(keys).size, `every attempt carries one Idempotency-Key: ${keys.join(", ")}`).toBe(1);
    expect(keys[0]).toBeTruthy();
    expect(await named(page, name)).toHaveLength(1);
  });
});
