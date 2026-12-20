import { request as httpRequest, Agent } from "node:http";
import { expect, test } from "vitest";
import { freePort, start, waitReady, startFiles } from "./process.ts";

function get(port: number, path: string, agent: Agent): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, agent }, (res) => {
      let body = "";
      res.on("data", (c: Buffer) => (body += c.toString()));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("keep-alive connections, idle or busy at SIGTERM, do not hold the drain to its deadline", async () => {
  const port = await freePort();
  const p = start("test/fixtures/slow-server.ts", { PORT: String(port), HOST: "127.0.0.1", ...startFiles() });
  const agent = new Agent({ keepAlive: true, keepAliveMsecs: 60_000, maxSockets: 2 });
  try {
    await waitReady(port);
    // Two keep-alive sockets: one will carry the slow request, the other stays idle.
    const warm = await Promise.all([get(port, "/livez", agent), get(port, "/livez", agent)]);
    expect(warm.map((r) => r.status)).toEqual([200, 200]);

    const slow = get(port, "/slow", agent);
    while (!p.output().includes("test.slow.started")) await new Promise((r) => setTimeout(r, 20));
    const sentAt = Date.now();
    p.child.kill("SIGTERM");

    const res = await slow;
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ done: true });

    expect(await p.exited).toBe(0);
    // The slow route takes 1.5 s; the drain must not wait anywhere near the 20 s deadline.
    expect(Date.now() - sentAt).toBeLessThan(6_000);
    expect(p.output()).not.toContain("chassis.drain.deadline");
  } finally {
    agent.destroy();
    if (p.child.exitCode === null) p.child.kill("SIGKILL");
  }
}, 30_000);
