import { defineConfig, devices } from '@playwright/test';

// Spike R4 (OP-429). PUBLIC_URL is Kong's public address from scripts/up (https://localhost:8443 in CI).
export default defineConfig({
  testDir: 'tests',
  retries: 0, // the spike measures flakiness, so a retry would hide it
  reporter: [['list'], ['json', { outputFile: 'results.json' }]],
  use: {
    baseURL: process.env.PUBLIC_URL ?? 'https://localhost:8443',
    // Kong's certificate is self-signed by scripts/secrets-init. The browser can't be pointed at it simply,
    // so the spike skips verification; OP-438 should trust secrets/kong_tls.crt instead (see the R4 note).
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
});
