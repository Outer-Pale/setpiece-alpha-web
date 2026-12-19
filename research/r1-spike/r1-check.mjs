// SPIKE R1 (OP-418): the acceptance script. Run: node r1-check.mjs [chromium]
// Signs test-dev in at Keycloak through the helper, calls /api/v1/examples, waits past the 60 s access token,
// calls again (refresh), checks no token reaches the browser (A9), signs out, and checks both sessions ended.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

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
const api = (path, init = {}) => page.evaluate(async ([p, i]) => {
  const r = await fetch(p, i);
  return { status: r.status, body: await r.text() };
}, [path, init]);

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
  const forged = await api('/api/v1/examples', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(forged.status, 403, forged.body);
  step('POST without the custom header: 403');

  // A9: no token in storage, readable cookies or the page.
  const seen = await page.evaluate(() => ({
    local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }),
    cookie: document.cookie, html: document.documentElement.outerHTML,
    scripts: [...document.scripts].map((s) => s.textContent).join('\n'),
  }));
  for (const [where, text] of Object.entries(seen)) {
    assert.ok(!JWT.test(text), `a JWT in ${where}`);
    assert.ok(!/refresh_token|access_token/i.test(text), `a token name in ${where}`);
  }
  assert.equal(seen.cookie, '', `document.cookie is not empty: ${seen.cookie}`);
  const cookies = await context.cookies(HELPER);
  for (const c of cookies) {
    assert.ok(c.httpOnly && c.secure, `${c.name} must be HttpOnly and Secure`);
    assert.ok(!JWT.test(c.value), `${c.name} holds a JWT`);
  }
  step(`A9 holds; helper cookies: ${cookies.map((c) => `${c.name} (HttpOnly, Secure, SameSite=${c.sameSite})`).join(', ')}`);

  // Refresh (AF-02): past the access token's lifetime the next call still answers 200.
  step(`waiting ${WAIT_MS / 1000}s past the access token's lifetime`);
  await page.waitForTimeout(WAIT_MS);
  const second = await api('/api/v1/examples');
  assert.equal(second.status, 200, second.body);
  const logs = execFileSync('docker', ['compose', 'logs', '--since', `${Math.ceil((Date.now() - t0) / 1000)}s`, 'helper'], { encoding: 'utf8' });
  assert.ok(logs.includes('"msg":"refreshed"'), 'the helper logged no refresh');
  assert.ok(!JWT.test(logs), 'a JWT in the helper log');
  step('/api/v1/examples 200 after expiry; the helper refreshed');

  // Sign out (AF-03): the helper drops its session and sends the browser to Keycloak's end_session.
  const out = await api('/auth/logout', { method: 'POST', headers: { 'x-setpiece-csrf': '1' } });
  assert.equal(out.status, 200, out.body);
  const { logoutUrl } = JSON.parse(out.body);
  await page.goto(logoutUrl);
  await page.waitForURL(`${HELPER}/`);
  step('signed out through end_session, back at the helper');

  const after = await api('/auth/me');
  assert.equal(after.status, 401, after.body);
  step('/auth/me 401');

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
