import type { Page } from "@playwright/test";
import { password, people, type Person } from "./people.ts";

/**
 * Fills Keycloak's real sign-in form for a person, on a page already showing it. The realm has organizations
 * on, so the username comes on one page and the password on a second (R4). Keycloak locks an account after
 * repeated wrong passwords, so a refused password throws at once and nothing tries again.
 */
export async function fillKeycloakForm(page: Page, who: Person): Promise<void> {
  await submitUsername(page, who);
  await page.locator("#password").fill(password());
  await page.locator("#kc-login").click();
  // After a good password Keycloak navigates away; after a bad one it shows the form again with an error.
  const refused = page.locator("#input-error, .kc-feedback-text, #input-error-password");
  const left = page.waitForURL((url) => !url.pathname.includes("/login-actions/"), { waitUntil: "commit" });
  const outcome = await Promise.race([
    left.then(() => "left" as const),
    refused.first().waitFor({ state: "visible" }).then(() => "refused" as const),
  ]);
  if (outcome === "refused") {
    throw new Error(`Keycloak refused the password for ${people[who]}: stopping before the account locks`);
  }
}

/**
 * Types a person's username on Keycloak's first page and submits it. Firefox now and then drops a click on
 * Sign In on the first Keycloak page after the helper's redirect: the button shows its hover, but no submit
 * event fires and no POST leaves the browser (OP-462). Submitting the form itself runs the same submit
 * handler and POST without depending on that click being delivered.
 */
export async function submitUsername(page: Page, who: Person): Promise<void> {
  await page.locator("#username").fill(people[who]);
  await page.locator("#kc-form-login").evaluate((form: HTMLFormElement) => {
    form.requestSubmit(form.querySelector<HTMLButtonElement>("#kc-login"));
  });
}

/** Signs a person in through the session helper: /auth/login sends the browser to Keycloak and back. */
export async function signIn(page: Page, who: Person, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/login?return_to=${encodeURIComponent(returnTo)}`);
  await fillKeycloakForm(page, who);
  // A path is resolved against the base URL, so this waits for the helper's own origin.
  await page.waitForURL(returnTo);
}

/** Submits Keycloak's form by its field, without the click Firefox can drop (see submitUsername, OP-462). */
export async function submit(page: Page, fields: Record<string, string>): Promise<void> {
  for (const [id, value] of Object.entries(fields)) await page.locator(`#${id}`).fill(value);
  await page
    .locator(`form:has(#${Object.keys(fields)[0]})`)
    .evaluate((form: HTMLFormElement) => form.requestSubmit(form.querySelector<HTMLElement>("[type=submit]")));
}
