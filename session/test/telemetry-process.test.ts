import { spawn } from "node:child_process";
import { expect, test } from "vitest";
import { freePort, ROOT, startFiles, waitReady } from "./process.ts";

// The image's start command (--import telemetry.ts, then the helper's run(); the fixture is run() with its secret
// files in a temporary directory) with a Collector address that refuses connections: the helper still becomes ready, and SIGTERM still exits 0 inside the 20 s drain.
test("with OTLP configured but the Collector down, the helper starts, and drains to exit 0", async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ["--import", "./src/telemetry.ts", "test/fixtures/slow-server.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      ...startFiles(),
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:9",
      OTEL_SERVICE_NAME: "web-session",
    },
  });
  let out = "";
  child.stdout.on("data", (b: Buffer) => (out += b.toString()));
  child.stderr.on("data", (b: Buffer) => (out += b.toString()));
  const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
  try {
    await waitReady(port, 15_000);
    expect((await fetch(`http://127.0.0.1:${port}/livez`)).status).toBe(200);
    const sentAt = Date.now();
    child.kill("SIGTERM");
    expect(await exited, out).toBe(0);
    expect(Date.now() - sentAt).toBeLessThan(20_000);
    expect(out).toContain("chassis.drain.complete");
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}, 45_000);
