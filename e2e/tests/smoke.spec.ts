import { createHash, randomBytes } from "node:crypto";
import { checkA11y, checkFirstLoad, expect, fillKeycloakForm, kongUrl, people, test, type Person } from "../fixtures/test.ts";

// The harness's own smoke tests (OP-438). The journeys A1 to A9 live in their own files (OP-442 to OP-446).

test.fixme("the helper serves the page, and /auth/me answers 401 signed out", async ({ page, request }) => {
  // fixme until OP-432's helper and scripts/alpha-up are in the workflow.
  const res = await page.goto("/");
  expect(res?.status()).toBe(200);
  await checkFirstLoad(page);
  await checkA11y(page);
  const me = await request.get("/auth/me", { headers: { "x-setpiece-csrf": "1" } });
  expect(me.status()).toBe(401);
});

for (const who of ["alice", "bob"] as const satisfies readonly Person[]) {
  test(`${who} gets through Keycloak's real sign-in form`, async ({ page }) => {
    // Until the helper serves /auth/login, open Keycloak's authorization page through Kong directly for the
    // test client. Nothing serves the redirect target, so wait only for the URL to commit (Firefox, R4).
    // The client requires PKCE: without a challenge Keycloak redirects straight back with an error.
    const challenge = createHash("sha256").update(randomBytes(32).toString("base64url")).digest("base64url");
    const redirect = `${kongUrl}/e2e-callback`;
    const auth = new URL(`${kongUrl}/realms/setpiece/protocol/openid-connect/auth`);
    auth.search = new URLSearchParams({
      client_id: "setpiece-test",
      redirect_uri: redirect,
      response_type: "code",
      scope: "openid",
      state: randomBytes(16).toString("base64url"),
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    await page.goto(auth.toString());
    await checkFirstLoad(page);
    await checkA11y(page);
    await fillKeycloakForm(page, who);
    await page.waitForURL(`${redirect}?*`, { waitUntil: "commit" });
    expect(new URL(page.url()).searchParams.get("code"), `no code for ${people[who]}`).toBeTruthy();
  });
}

test("the set-up API makes an example for Alice that Bob cannot read, and cleans it up", async ({ api }) => {
  const alice = await api("alice");
  const bob = await api("bob");
  const example = await alice.createExample();
  expect((await alice.getExample(example.id)).status).toBe(200);
  expect([403, 404]).toContain((await bob.getExample(example.id)).status);
  await alice.deleteExample(example.id);
  expect((await alice.getExample(example.id)).status).toBe(404);
});
