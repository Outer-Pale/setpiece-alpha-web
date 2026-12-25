import { expect, test } from "vitest";
import { run } from "../src/server.ts";
import { startFiles } from "./process.ts";

test("TRUSTED_PROXIES from the environment reaches the running helper", async () => {
  const { TEST_SECRETS_ROOT, TENANTS_FILE } = startFiles();
  const app = await run({
    env: { PORT: "0", HOST: "127.0.0.1", LOG_LEVEL: "error", TENANTS_FILE, TRUSTED_PROXIES: "fd00:9::/64,127.0.0.1" },
    secretsRoot: TEST_SECRETS_ROOT!,
    routes: (server) => {
      server.get("/test-address", async (request) => ({ address: request.ip }));
    },
  });
  try {
    const { port } = app.server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/test-address`, { headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.7" } });
    expect(await res.json()).toEqual({ address: "203.0.113.7" });
  } finally {
    await app.close();
  }
});
