import { expect, test, vi } from "vitest";
import { run } from "../src/server.ts";
import { startFiles } from "./process.ts";

// Independent test for plan 1.10 (jit): SUPPORT_CONTACT through the real start-up. Only the image puts the web app
// in session/public, so WEB_ROOT is a stand-in here.
vi.mock("../src/static.ts", async (original) => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "web-dist-"));
  writeFileSync(join(root, "index.html"), "<!doctype html><html><head><title>alpha</title></head><body></body></html>");
  return { ...(await original<typeof import("../src/static.ts")>()), WEB_ROOT: root };
});

test("jit 1.10 contact-env: a phone number alone in SUPPORT_CONTACT keeps its leading zero, in the app's page and the failure page", async () => {
  const { TEST_SECRETS_ROOT, TENANTS_FILE } = startFiles();
  const app = await run({
    env: { PORT: "0", HOST: "127.0.0.1", LOG_LEVEL: "fatal", TENANTS_FILE, SUPPORT_CONTACT: "01632960123" },
    secretsRoot: TEST_SECRETS_ROOT!,
  });
  try {
    const { port } = app.server.address() as { port: number };
    const page = await fetch(`http://127.0.0.1:${port}/examples/123`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<meta name="support-contact" content="01632960123">');
    const failed = await fetch(`http://127.0.0.1:${port}/auth/callback?state=nope&code=x`);
    expect(failed.status).toBe(400);
    expect(await failed.text()).toContain("Need help? Contact 01632960123.");
  } finally {
    await app.close();
  }
});
