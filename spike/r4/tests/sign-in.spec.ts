import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The journey before the session helper exists (OP-429): Keycloak's sign-in page through Kong for
// setpiece-test, sign in as test-dev, check the redirect, then one API call through Kong.
const client = 'setpiece-test';
const user = 'test-dev';
const passwordFile = process.env.TEST_PASSWORD_FILE ?? 'secrets/keycloak_test_user_password';
const oidc = '/realms/setpiece/protocol/openid-connect';

const b64url = (b: Buffer) => b.toString('base64url');

test('test-dev signs in through Kong and calls sample', async ({ page, request, baseURL }) => {
  const password = readFileSync(passwordFile, 'utf8');
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash('sha256').update(verifier).digest());
  const state = b64url(randomBytes(16));
  const redirectUri = `${baseURL}/r4-callback`;

  const auth = new URL(`${baseURL}${oidc}/auth`);
  auth.search = new URLSearchParams({
    client_id: client,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  await page.goto(auth.toString());
  // The realm has organizations on, so Keycloak asks for the username first and the password on a second page.
  await page.locator('#username').fill(user);
  await page.locator('#kc-login').click();
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();

  // Nothing serves the callback yet, so Kong answers 404 there. Firefox doesn't let page.route answer a
  // navigation that arrives by redirect, so the test only waits for the URL to commit and reads the code from it.
  await page.waitForURL('**/r4-callback*', { waitUntil: 'commit' });
  const back = new URL(page.url());
  expect(`${back.origin}${back.pathname}`).toBe(redirectUri);
  expect(back.searchParams.get('state')).toBe(state);
  const code = back.searchParams.get('code');
  expect(code).toBeTruthy();

  const token = await request.post(`${oidc}/token`, {
    form: {
      grant_type: 'authorization_code',
      client_id: client,
      code: code!,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    },
  });
  expect(token.status()).toBe(200);
  const { access_token } = await token.json();

  const list = await request.get('/v1/examples', { headers: { Authorization: `Bearer ${access_token}` } });
  expect(list.status()).toBe(200);
});
