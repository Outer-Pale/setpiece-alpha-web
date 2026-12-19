// SPIKE R1 (OP-418): the acceptance script. Run: node r1-check.mjs [chromium]
// Signs test-dev in at Keycloak through the helper, calls /api/v1/examples, waits past the 60 s access token,
// calls again (refresh), checks no token reaches the browser (A9), signs out, and checks both sessions ended.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const { chromium, request: pwRequest } = createRequire(import.meta.url)('playwright');

const HELPER = process.env.HELPER_ORIGIN ?? 'http://localhost:3000';
const KC = process.env.PUBLIC_URL ?? 'https://localhost:8443';
const PASSWORD = readFileSync(process.env.PASSWORD_FILE ?? '../../../set-piece-project/secrets/keycloak_test_user_password', 'utf8');
const WAIT_MS = Number(process.env.WAIT_MS ?? 65_000); // the client's access token lives 60 s
const JWT = /eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]+/;
const t0 = Date.now();
const step = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);

const browser = await chromium.launch();
const context = await browser.newContext({ ignoreHTTPSErrors: true }); // Kong's self-signed certificate
const page = await context.newPage();
// Every helper response body is kept, to check no token ever comes back to the browser (A9).
const bodies = [];
page.on('response', async (r) => { if (r.url().startsWith(HELPER)) bodies.push(`${r.url()} ${await r.text().catch(() => '')}`); });
const api = (path, init = {}) => page.evaluate(async ([p, i]) => {
  const r = await fetch(p, { ...i, headers: { 'x-setpiece-csrf': '1', ...i.headers } });
  return { status: r.status, body: await r.text() };
}, [path, init]);

async function checkA9(when) {
  const seen = await page.evaluate(() => ({
    local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }),
    cookie: document.cookie, html: document.documentElement.outerHTML,
    scripts: [...document.scripts].map((s) => s.textContent).join('\n'),
  }));
  seen.responses = bodies.join('\n');
  for (const [where, text] of Object.entries(seen)) {
    assert.ok(!JWT.test(text), `a JWT in ${where} (${when})`);
    assert.ok(!/refresh_token|access_token|id_token/i.test(text), `a token name in ${where} (${when})`);
  }
  assert.equal(seen.cookie, '', `document.cookie is not empty: ${seen.cookie}`);
  const cookies = await context.cookies(HELPER);
  for (const c of cookies) {
    assert.ok(c.httpOnly && c.secure, `${c.name} must be HttpOnly and Secure`);
    assert.ok(!JWT.test(c.value), `${c.name} holds a JWT`);
  }
  return cookies;
}

try {
  // Sign in (AF-01): the helper sends the browser to Keycloak through Kong, and back.
  await page.goto(`${HELPER}/auth/login`);
  assert.ok(page.url().startsWith(`${KC}/realms/setpiece/`), `at Keycloak, got ${page.url()}`);
  // Organizations are on, so Keycloak asks for the username first, then the password.
  await page.fill('#username', 'test-dev');
  await page.click('#kc-login');
  await page.fill('#password', PASSWORD);
  await Promise.all([page.waitForURL(`${HELPER}/`), page.click('#kc-login')]);
  step('signed in, back at the helper');

  const me = await api('/auth/me');
  assert.equal(me.status, 200, me.body);
  step(`/auth/me 200: ${me.body}`);

  const first = await api('/api/v1/examples');
  assert.equal(first.status, 200, first.body);
  step(`/api/v1/examples 200 (first token)`);

  // AN-02: a state-changing call without the custom header is refused before it reaches Kong.
  const forged = await api('/api/v1/examples', { method: 'POST', headers: { 'content-type': 'application/json', 'x-setpiece-csrf': '0' }, body: '{}' });
  assert.equal(forged.status, 403, forged.body);
  step('POST without the custom header: 403');

  // AN-02: the custom header is needed on every fetch endpoint, GET included.
  const bare = await page.evaluate(async () => (await fetch('/api/v1/examples')).status);
  assert.equal(bare, 403);
  step('GET /api without the custom header: 403');

  // A9: no token in storage, readable cookies, the page or any helper response.
  const cookies = await checkA9('signed in');
  const sessionCookie = cookies.find((c) => c.name.startsWith('__Host-Http-'));
  step(`A9 holds; helper cookies: ${cookies.map((c) => `${c.name} (HttpOnly, Secure, SameSite=${c.sameSite})`).join(', ')}`);

  // Refresh (AF-02): past the access token's lifetime the next call still answers 200.
  step(`waiting ${WAIT_MS / 1000}s past the access token's lifetime`);
  await page.waitForTimeout(WAIT_MS);
  // Three calls at once after expiry: all 200, and one refresh between them (single-flight).
  const seconds = await Promise.all([1, 2, 3].map(() => api('/api/v1/examples')));
  for (const r of seconds) assert.equal(r.status, 200, r.body);
  const logs = execFileSync('docker', ['compose', 'logs', '--since', `${Math.ceil((Date.now() - t0) / 1000)}s`, 'helper'], { encoding: 'utf8' });
  assert.equal(logs.split('"msg":"refreshed"').length - 1, 1, 'expected exactly one refresh');
  assert.ok(!JWT.test(logs), 'a JWT in the helper log');
  step('3 concurrent /api/v1/examples 200 after expiry; the helper refreshed once');

  // Sign out (AF-03): the helper drops its session and ends Keycloak's on the back channel; no token reaches the browser.
  const out = await api('/auth/logout', { method: 'POST' });
  assert.equal(out.status, 204, out.body);
  await page.goto(`${HELPER}/`);
  step('signed out (204)');

  const after = await api('/auth/me');
  assert.equal(after.status, 401, after.body);
  // The server dropped the session: the old cookie, replayed, is refused too.
  const replay = await pwRequest.newContext({ extraHTTPHeaders: { cookie: `${sessionCookie.name}=${sessionCookie.value}`, 'x-setpiece-csrf': '1' } });
  const replayed = await replay.get(`${HELPER}/auth/me`);
  assert.equal(replayed.status(), 401);
  await replay.dispose();
  await checkA9('signed out');
  step('/auth/me 401, and 401 with the old cookie replayed; A9 still holds');

  // The Keycloak session ended: a new sign-in asks for the password again.
  await page.goto(`${HELPER}/auth/login`);
  assert.ok(page.url().startsWith(`${KC}/realms/setpiece/`), `expected Keycloak's login page, got ${page.url()}`);
  // Identity-first login: the username, then the password; a live Keycloak session would have sent us straight back.
  await page.fill('#username', 'test-dev');
  await page.click('#kc-login');
  await page.waitForSelector('#password', { timeout: 10_000 });
  assert.ok(page.url().startsWith(`${KC}/`), `left Keycloak without a password: ${page.url()}`);
  step('Keycloak asks for the password again');
  console.log('R1 CHECK PASS');
} catch (e) {
  await page.screenshot({ path: `results/fail-${Date.now()}.png` }).catch(() => {});
  console.log('R1 CHECK FAIL', e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
