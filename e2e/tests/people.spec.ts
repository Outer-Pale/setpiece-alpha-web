import type { Page } from "@playwright/test";
import type { paths } from "../../web/src/api/generated/people.ts";
import { expect, test } from "../fixtures/test.ts";

// Plan 2.10: the stack runs the people service, and the app's own session reaches it through the helper and Kong.
// The Share dialog's own tests are journey 3's; here the page's own fetch asks, as web/src/api does, for who is left out.

type People = paths["/v1/people"]["get"]["responses"][200]["content"]["application/json"];

const ask = (page: Page, path: string): Promise<{ status: number; body: unknown }> =>
  page.evaluate(async (url) => {
    const res = await fetch(url, { headers: { "x-setpiece-csrf": "1" } });
    return { status: res.status, body: (await res.json().catch(() => undefined)) as unknown };
  }, `/api${path}`);

test("a signed-in person gets their colleagues by name, and nobody outside the organisation", async ({ personPage }) => {
  const alice = await personPage("alice");
  const { status, body } = await ask(alice, "/v1/people?pageSize=500");
  expect(status, JSON.stringify(body)).toBe(200);
  const { items } = body as People;
  // The test people of set-piece-project's keycloak/realm.test.json.
  const bob = items.find((person) => person.email === "test-dev-2@example.test");
  expect(bob?.name).toBe("Bob Example");
  const emails = items.map((person) => person.email);
  expect(emails).toContain("test-dev@example.test");
  expect(emails).not.toContain("test-no-org@example.test");
  expect(emails).not.toContain("test-unknown@example.test");

  // The question that only services may ask stays off the gateway.
  expect((await ask(alice, `/v1/people/${bob!.id}/active`)).status).toBe(404);
});
