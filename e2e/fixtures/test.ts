import { test as base, type Page } from "@playwright/test";
import { Api } from "./api.ts";
import { signIn } from "./keycloak.ts";
import type { Person } from "./people.ts";

type Fixtures = {
  /** Set-up API calls as a person; every example made through it is deleted after the test. */
  api: (who: Person) => Promise<Api>;
  /** A page in a browser context of its own for a person, signed in through the helper. */
  personPage: (who: Person) => Promise<Page>;
};

export const test = base.extend<Fixtures>({
  // Playwright reads a fixture's first argument as a destructuring pattern, so the empty one is required.
  // eslint-disable-next-line no-empty-pattern
  api: async ({}, use) => {
    const made: Api[] = [];
    await use(async (who) => {
      const api = await Api.as(who);
      made.push(api);
      return api;
    });
    const results = await Promise.allSettled(made.map((api) => api.dispose()));
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
  },
  personPage: async ({ browser, baseURL }, use) => {
    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    await use(async (who) => {
      const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
      contexts.push(context);
      const page = await context.newPage();
      await signIn(page, who);
      return page;
    });
    for (const context of contexts) await context.close();
  },
});

export { expect } from "@playwright/test";
export { signIn, fillKeycloakForm, submitUsername } from "./keycloak.ts";
export { checkA11y, checkFirstLoad } from "./warnings.ts";
export { people, kongUrl, type Person } from "./people.ts";
