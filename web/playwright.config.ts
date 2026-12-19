import { defineConfig, devices } from "@playwright/test";

// The CSP shell check (OP-427) against `vite preview`, which sends the CSP
// header from csp.ts. PLAYWRIGHT_CHROMIUM_PATH lets a cloud session use its
// pre-installed Chromium; CI installs Playwright's own browsers.
const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: "e2e-csp",
  reporter: "list",
  use: { baseURL: "http://localhost:4173" },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}) },
    },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: {
    command: "vite build && vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    env: { COMMIT: "abc1234" },
    reuseExistingServer: false,
  },
});
