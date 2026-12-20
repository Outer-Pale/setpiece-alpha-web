import { defineConfig, devices } from "@playwright/test";

// The alpha e2e harness (OP-438). The browser talks to the session helper (ALPHA_URL, published as
// 127.0.0.1:4000:8080); Keycloak's pages and the set-up API calls go through Kong (KONG_URL).
export default defineConfig({
  testDir: "tests",
  // Kong rate-limits per client address and every browser shares the helper's address: one worker (CLAUDE.md).
  workers: 1,
  fullyParallel: false,
  // No retries, so "three green runs in a row on main" (charter) means something (R4).
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  use: {
    baseURL: process.env.ALPHA_URL ?? "http://localhost:4000",
    // Keycloak sits behind Kong's certificate, self-signed by the platform's scripts/secrets-init.
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
});
