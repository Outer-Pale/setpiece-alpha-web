import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, fillKeycloakForm, kongUrl, people, test } from "../fixtures/test.ts";

// Journey 1 (OP-442): a signed-out person opens a page, signs in through Keycloak, lands on the page they asked
// for, creates an example, reloads and is still signed in. Visible words are copied from design/ (screens.md,
// site-map.md) and the person and organisation names from set-piece-project's keycloak/realm.test.json and
// deploy/tenants.yaml.

/** Waits for Keycloak's own sign-in form, served through Kong, to ask for a username. */
async function expectKeycloakForm(page: Page): Promise<void> {
  await expect(page.locator("#username")).toBeVisible();
  expect(new URL(page.url()).origin).toBe(new URL(kongUrl).origin);
}

test("[A1] journey 1: signed out, sign in as Alice, land on the page asked for, create, reload, still signed in", async ({
  page,
  api,
}) => {
  await page.goto("/examples");
  await expectKeycloakForm(page);
  await fillKeycloakForm(page, "alice");

  // Back on the helper, on the page asked for, with Alice's name and her organisation shown.
  await page.waitForURL("/examples");
  await expect(page.getByTestId("person-name")).toHaveText("Alice Example");
  await expect(page.getByTestId("org-name")).toHaveText("Development");
  await expect(page.getByRole("heading", { name: "Examples", level: 1 })).toBeVisible();

  const name = `A1 ${randomUUID().slice(0, 8)}`;
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/examples\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  // Deleted by the set-up API after the test, whatever happens below.
  (await api("alice")).adopt(id);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await page.goto("/examples");
  // Let this load's own /auth/me settle first, so the wait below can only see the reload's.
  await expect(page.getByRole("link", { name })).toBeVisible();
  // Still signed in after a reload: /auth/me answers 200 and nothing goes back to /auth/login (Keycloak's own
  // session would otherwise bring the browser straight back signed in, hiding a lost session cookie).
  const signIns: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/auth/login") signIns.push(req.url());
  });
  const me = page.waitForResponse((res) => new URL(res.url()).pathname === "/auth/me");
  await page.reload();
  expect((await me).status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe("/examples");
  await expect(page.getByTestId("person-name")).toHaveText("Alice Example");
  await expect(page.getByRole("link", { name })).toBeVisible();
  expect(signIns, "a trip to /auth/login after the reload").toEqual([]);
});

test("[A1] journey 6, sign-out half: ends on /signed-out, and the next visit asks Keycloak for the password", async ({
  personPage,
}) => {
  const page = await personPage("alice");
  await page.getByTestId("person-name").click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL("/signed-out");
  await expect(page.getByRole("heading", { name: "You are signed out" })).toBeVisible();

  // The Keycloak session ended too (back-channel logout, R1): the next visit shows the sign-in form again
  // rather than coming straight back, and it goes on to ask for the password.
  await page.goto("/examples");
  await expectKeycloakForm(page);
  await page.locator("#username").fill(people.alice);
  await page.locator("#kc-login").click();
  await expect(page.locator("#password")).toBeVisible();
});
