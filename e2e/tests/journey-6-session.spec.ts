import { randomUUID } from "node:crypto";
import type { Page, Request } from "@playwright/test";
import { HELPER, restart, startHealthy } from "../fixtures/docker.ts";
import { expect, fillKeycloakForm, test, type Person } from "../fixtures/test.ts";

// Journey 6 (OP-443): a session lapses (A8). The helper keeps sessions in its own memory, so restarting its
// container ends Alice's session on the server side while her browser still holds the cookie. Her next action
// goes to sign-in and back to the same page with her typing restored; after sign-out a deep link goes through
// sign-in to that link. Words are design/screens.md's. This file runs after every other test (the `-last`
// projects in playwright.config.ts).

/**
 * Does `action`, which must send the app to sign in, and follows the round trip back to `url`: the helper's
 * /auth/login, Keycloak's authorization page, then the helper's callback. Keycloak's own session can outlive
 * the helper's, and then Keycloak redirects straight back without its form (the issue's notes), so both are
 * accepted. The redirects don't commit a page, so they are watched as requests, not URLs; the waits are set up
 * before the action so none is missed.
 */
async function signInBackTo(page: Page, who: Person, url: string, action: () => Promise<unknown>): Promise<void> {
  const path = (p: string) => (r: Request) => new URL(r.url()).pathname === p;
  const login = page.waitForRequest(path("/auth/login"));
  const keycloak = page.waitForRequest(path("/realms/setpiece/protocol/openid-connect/auth"));
  const callback = page.waitForRequest(path("/auth/callback")).then(() => "back" as const);
  const form = page
    .locator("#username")
    .waitFor({ state: "visible" })
    .then(() => "form" as const);
  // The race's loser may never settle while the test runs; its later rejection is not an error.
  for (const wait of [login, keycloak, callback, form]) wait.catch(() => {});
  // Marks this document, so the one the round trip ends on can be told apart (it has the same URL).
  await page.evaluate(() => Object.assign(window, { beforeSignIn: true }));
  await action();
  const asked = await login;
  expect(new URL(asked.url()).searchParams.get("return_to")).toBe(new URL(url, page.url()).pathname);
  await keycloak;
  if ((await Promise.race([callback, form])) === "form") await fillKeycloakForm(page, who);
  await callback;
  // Until the callback's redirect commits, the old document (same URL, same dialog) is still showing, so wait
  // for a new one before anything looks at the page.
  await page.waitForFunction(() => !("beforeSignIn" in window));
  await page.waitForURL(url);
}

test("[A8] a lapsed session goes to sign-in and back to the same page with the typed name restored", async ({
  api,
  personPage,
}) => {
  const alice = await api("alice");
  const example = await alice.createExample();
  const page = await personPage("alice");
  await page.goto(`/examples/${example.id}`);
  await expect(page.getByRole("heading", { level: 1, name: example.name })).toBeVisible();

  await page.getByRole("button", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename this example" });
  const typed = `e2e ${randomUUID().slice(0, 8)}`;
  await rename.getByLabel("Name").fill(typed);
  const before = page.url();

  try {
    restart(HELPER);
  } finally {
    await startHealthy(HELPER);
  }

  // Her next action: the forward answers 401 for the unknown session, and the app sends her to sign in.
  await signInBackTo(page, "alice", before, () => rename.getByRole("button", { name: "Save" }).click());

  expect(page.url()).toBe(before);
  await expect(rename).toBeVisible();
  await expect(rename.getByLabel("Name")).toHaveValue(typed);
});

test("[A8] after sign-out a deep link goes to sign-in and back to that link", async ({ api, personPage }) => {
  const alice = await api("alice");
  const example = await alice.createExample();
  const page = await personPage("alice");
  await page.goto("/examples");

  await page.getByTestId("person-name").click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL("/signed-out");
  await expect(page.getByRole("heading", { level: 1, name: "You are signed out" })).toBeVisible();

  const link = `/examples/${example.id}`;
  await signInBackTo(page, "alice", link, () => page.goto(link, { waitUntil: "commit" }));

  expect(new URL(page.url()).pathname).toBe(link);
  await expect(page.getByRole("heading", { level: 1, name: example.name })).toBeVisible();
});
