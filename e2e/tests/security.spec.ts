import { randomUUID } from "node:crypto";
import { request, type Page } from "@playwright/test";
import { expect, signIn, test } from "../fixtures/test.ts";

// The security checks from milestone M1 (OP-442): no token within the browser's reach (A9), the session cookie's
// flags (AN-01), the CSRF header and Origin check (AN-02), the content policy (AN-04), and what an unreadable
// example looks like (A6). Visible words are copied from design/message-catalogue.md.

/** The session cookie the helper sets at sign-in (session/src/auth/cookie.ts; R1.5). */
const SESSION_COOKIE = "__Host-Http-setpiece_session";
/** The start of a base64url JSON object, as every JWT begins (`{"`), then enough to rule out chance matches. */
const JWT_SHAPE = /eyJ[A-Za-z0-9_-]{16,}/;

/** Every text body the page received from the helper's origin, collected from the first navigation on. */
function collectBodies(page: Page, origin: string): Promise<{ url: string; body: string }>[] {
  const bodies: Promise<{ url: string; body: string }>[] = [];
  page.on("response", (res) => {
    if (new URL(res.url()).origin !== origin) return;
    const type = res.headers()["content-type"] ?? "";
    if (!/json|text|javascript|html/.test(type)) return;
    // A redirect has no body to read; anything else that can't be read counts as empty.
    bodies.push(res.text().then((body) => ({ url: res.url(), body }), () => ({ url: res.url(), body: "" })));
  });
  return bodies;
}

test("[A9] [AN-01] after sign-in no token is in storage, cookies, globals or any body, and the session cookie is HttpOnly, Secure and SameSite", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const bodies = collectBodies(page, origin);
  await signIn(page, "alice", "/examples");
  // Visit pages that ask the helper something: who I am (/auth/me) and the list (/api).
  await expect(page.getByTestId("person-name")).toHaveText("Alice Example");
  await page.goto("/me");
  await expect(page.getByRole("heading", { name: "My profile", level: 1 })).toBeVisible();
  await page.goto("/examples");
  await expect(page.getByRole("heading", { name: "Examples", level: 1 })).toBeVisible();

  const reachable = await page.evaluate(() => {
    const dump = (s: Storage) => JSON.stringify(Object.fromEntries(Object.entries(s)));
    const globals: string[] = [];
    for (const key of Object.getOwnPropertyNames(window)) {
      let value: unknown;
      try {
        value = (window as unknown as Record<string, unknown>)[key];
      } catch {
        continue;
      }
      if (typeof value === "string") globals.push(`${key}=${value}`);
      else if (value !== null && typeof value === "object") {
        try {
          globals.push(`${key}=${JSON.stringify(value)}`);
        } catch {
          // Cyclic or host objects (document, window itself) can't be serialised; their strings are the page's own.
        }
      }
    }
    return {
      localStorage: dump(localStorage),
      sessionStorage: dump(sessionStorage),
      cookie: document.cookie,
      globals: globals.join("\n"),
    };
  });
  // Booleans, not the text: a failure must not print the token it found into the CI log.
  for (const [where, text] of Object.entries(reachable)) {
    expect(JWT_SHAPE.test(text), `a JWT-shaped string in ${where}`).toBe(false);
  }
  // The session cookie is HttpOnly, so page script sees no cookie of the helper's at all.
  expect(reachable.cookie).not.toContain(SESSION_COOKIE);

  const received = await Promise.all(bodies);
  // The bodies that could carry a token must have been read, or the scan below proves nothing.
  for (const path of ["/auth/me", "/api/v1/examples"]) {
    const read = received.filter((r) => new URL(r.url).pathname === path && r.body !== "");
    expect(read.length, `no body read for ${path}`).toBeGreaterThan(0);
  }
  for (const { url, body } of received) {
    expect(JWT_SHAPE.test(body), `a JWT-shaped string in the body of ${new URL(url).pathname}`).toBe(false);
  }

  const cookies = await page.context().cookies(origin);
  const session = cookies.find((c) => c.name === SESSION_COOKIE);
  expect(session, `no ${SESSION_COOKIE} cookie`).toBeDefined();
  expect(session!.httpOnly).toBe(true);
  expect(session!.secure).toBe(true);
  // The spec asks for at least Lax; the helper sets Strict (R1.5), which is stricter. None would fail.
  expect(["Strict", "Lax"]).toContain(session!.sameSite);
  expect(JWT_SHAPE.test(session!.value), "the cookie holds a token").toBe(false);
});

test("[AN-04] the page's content policy allows same-origin scripts only, and an injected inline script does not run", async ({
  page,
}) => {
  // /signed-out needs no session, so this check doesn't depend on Keycloak.
  const res = await page.goto("/signed-out");
  const csp = res?.headers()["content-security-policy"] ?? "";
  const directives = new Map(
    csp.split(";").map((d) => {
      const [name = "", ...sources] = d.trim().split(/\s+/);
      return [name, sources] as const;
    }),
  );
  expect(directives.get("script-src"), csp).toEqual(["'self'"]);
  expect(directives.get("object-src"), csp).toEqual(["'none'"]);
  await expect(page.getByRole("heading", { name: "You are signed out" })).toBeVisible();

  const outcome = await page.evaluate(
    () =>
      new Promise<{ ran: boolean; blocked: string | undefined }>((resolve) => {
        const ran = () => (window as { __inlineRan?: boolean }).__inlineRan === true;
        // The violation event is queued as a task: settle when it comes, or after 5 s without it.
        const timer = setTimeout(() => resolve({ ran: ran(), blocked: undefined }), 5000);
        document.addEventListener("securitypolicyviolation", (e) => {
          clearTimeout(timer);
          resolve({ ran: ran(), blocked: e.effectiveDirective });
        });
        const script = document.createElement("script");
        script.textContent = "window.__inlineRan = true";
        document.head.append(script);
      }),
  );
  expect(outcome.ran, "the inline script ran").toBe(false);
  expect(outcome.blocked).toMatch(/^script-src/);
});

test("[AN-02] a POST to /api/v1/examples from another origin, with the session cookie, is refused with 403", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  await signIn(page, "alice", "/examples");
  const session = (await page.context().cookies(origin)).find((c) => c.name === SESSION_COOKIE);
  expect(session, "signed in, with a session cookie").toBeDefined();
  const cookie = `${session!.name}=${session!.value}`;
  // A request context of its own, so the only cookie sent is the one given here.
  const http = await request.newContext();
  const url = `${origin}/api/v1/examples`;
  // Every POST carries an Idempotency-Key and a body sample would refuse, so nothing is created even if a check
  // let it through: the status alone tells which layer answered.
  const post = (headers: Record<string, string>) =>
    http.post(url, { headers: { cookie, "idempotency-key": randomUUID(), ...headers }, data: { name: "" } });

  // Another origin, even with the CSRF header and the cookie: refused by the Origin check.
  const foreign = await post({ origin: "http://evil.test", "x-setpiece-csrf": "1" });
  expect(foreign.status(), await foreign.text()).toBe(403);
  // The helper's own origin without the CSRF header: refused by the header check.
  const noHeader = await post({ origin });
  expect(noHeader.status(), await noHeader.text()).toBe(403);
  // The control: the same request with both passes the helper and reaches sample, which refuses the empty name.
  const control = await post({ origin, "x-setpiece-csrf": "1" });
  expect(control.status(), await control.text()).toBe(400);
  await http.dispose();

  // And the browser's own cross-site attempt: a form on another origin posting to the helper. SameSite keeps the
  // cookie back and the helper refuses the request without the header. 127.0.0.1 is another site than localhost,
  // and unlike a made-up host name Firefox doesn't upgrade it to https; the route answers before the helper does.
  expect(new URL(origin).hostname, "the helper must be on localhost for 127.0.0.1 to be another site").toBe("localhost");
  // The control for the cookie check below: a same-origin request does list the session cookie in its headers.
  const [sameSite] = await Promise.all([
    page.waitForRequest((req) => new URL(req.url()).pathname === "/auth/me"),
    page.goto("/examples"),
  ]);
  expect((await sameSite.allHeaders())["cookie"] ?? "", "no cookie on a same-origin request").toContain(SESSION_COOKIE);
  const evil = `http://127.0.0.1:${new URL(origin).port}/evil`;
  await page.route(evil, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<form method="post" action="${url}"><input name="name" value="csrf"></form>
             <script>document.forms[0].submit()</script>`,
    }),
  );
  const [refused] = await Promise.all([
    page.waitForResponse((res) => res.url() === url && res.request().method() === "POST"),
    // The form submits at once and navigates away, so wait only for the first page to commit (Firefox).
    page.goto(evil, { waitUntil: "commit" }),
  ]);
  expect(refused.status()).toBe(403);
  const sent = (await refused.request().allHeaders())["cookie"] ?? "";
  expect(sent, "SameSite let the session cookie go with a cross-site form").not.toContain(SESSION_COOKIE);
});

test("[A6] an unreadable example shows the not-available state after one request, and Kong answers 404 for a random id", async ({
  api,
  personPage,
}) => {
  // OP-434's deferred live check: straight to sample through Kong, outside the browser.
  const alice = await api("alice");
  const random = randomUUID();
  expect((await alice.getExample(random)).status).toBe(404);
  const hers = await alice.createExample();

  const bob = await personPage("bob");
  for (const id of [random, hers.id]) {
    const reads: string[] = [];
    const path = `/api/v1/examples/${id}`;
    bob.on("request", (req) => {
      if (new URL(req.url()).pathname === path) reads.push(req.method());
    });
    await bob.goto(`/examples/${id}`);
    await expect(bob.getByRole("heading", { name: "Example not available", level: 1 })).toBeVisible();
    await expect(bob.getByText("It may have been deleted, or it hasn't been shared with you.")).toBeVisible();
    // Coming back to the tab must not send it again (OP-434 review): TanStack Query v5's focusManager listens
    // for visibilitychange on window (a real tab switch bubbles there from document), so fire it on window,
    // wait out the first retry delay (500 ms, web/src/api/retry.ts) with room to spare, then count.
    await bob.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await bob.waitForTimeout(1500);
    expect(reads, `requests for ${path}`).toEqual(["GET"]);
  }
});
