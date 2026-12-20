import type { Page } from "@playwright/test";
import { password, people, type Person } from "./people.ts";

/**
 * Fills Keycloak's real sign-in form for a person, on a page already showing it. The realm has organizations
 * on, so the username comes on one page and the password on a second (R4). Keycloak locks an account after
 * repeated wrong passwords, so a refused password throws at once and nothing tries again.
 */
export async function fillKeycloakForm(page: Page, who: Person): Promise<void> {
  await page.locator("#username").fill(people[who]);
  // Firefox once dropped this submit: the click landed, the button stayed enabled and no request left the page
  // (e2e run 50568107967 on main, A9). So click again while the username page is still showing with Sign In
  // enabled. A submit that did go out disables the button (the form's onsubmit), so a slow one is never clicked
  // twice, and a click can't land on the password page's button, which shares the id.
  const passwordField = page.locator("#password");
  const signIn = page.locator("#kc-login");
  const dropped = async () =>
    new URL(page.url()).pathname.endsWith("/openid-connect/auth") &&
    !(await passwordField.isVisible()) &&
    (await signIn.isEnabled());
  for (let tries = 0; tries === 0 || (tries < 3 && (await dropped())); tries++) {
    await signIn.click(tries === 0 ? {} : { timeout: 5_000 });
    await passwordField.waitFor({ timeout: 5_000 }).catch(() => undefined);
  }
  await passwordField.fill(password());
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

/** Signs a person in through the session helper: /auth/login sends the browser to Keycloak and back. */
export async function signIn(page: Page, who: Person, returnTo = "/"): Promise<void> {
  await page.goto(`/auth/login?return_to=${encodeURIComponent(returnTo)}`);
  await fillKeycloakForm(page, who);
  // A path is resolved against the base URL, so this waits for the helper's own origin.
  await page.waitForURL(returnTo);
}
