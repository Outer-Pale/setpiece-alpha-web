import { expect, test } from "vitest";
import { freePort, start, waitReady, startFiles } from "./process.ts";

test("a request in flight at SIGTERM completes, and the process exits 0 within 20 s", async () => {
  const port = await freePort();
  const p = start("test/fixtures/slow-server.ts", { PORT: String(port), HOST: "127.0.0.1", ...startFiles() });
  await waitReady(port);
  expect((await fetch(`http://127.0.0.1:${port}/livez`)).status).toBe(200);

  const inFlight = fetch(`http://127.0.0.1:${port}/slow`);
  while (!p.output().includes("test.slow.started")) await new Promise((r) => setTimeout(r, 20));
  const sentAt = Date.now();
  p.child.kill("SIGTERM");

  const response = await inFlight;
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ done: true });
  // New connections are refused once the drain has started.
  await expect(fetch(`http://127.0.0.1:${port}/livez`)).rejects.toThrow();

  expect(await p.exited).toBe(0);
  expect(Date.now() - sentAt).toBeLessThan(20_000);
  expect(p.output()).toContain("chassis.drain.complete");
}, 30_000);
