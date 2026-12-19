import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { expect, test } from "vitest";
import { buildApp } from "../src/server.ts";

// Probes run every few seconds, so even at debug they log nothing below warn; other requests still log.
test("health probes write no request line even at debug, while other requests do", async () => {
  const lines: string[] = [];
  const logger = createChassisLogger({ service: "web-session", level: "debug", write: (l) => lines.push(l) });
  const lifecycle = createLifecycle();
  const app = await buildApp(logger, lifecycle);
  app.get("/probe", async () => ({ ok: true }));

  expect((await app.inject("/livez")).statusCode).toBe(200);
  expect((await app.inject("/readyz")).statusCode).toBe(503);
  lifecycle.markReady();
  expect((await app.inject("/readyz")).statusCode).toBe(200);
  expect((await app.inject("/probe")).statusCode).toBe(200);
  await app.close();

  const records = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  const paths = records.filter((r) => r["msg"] === "request completed").map((r) => r["path"]);
  expect(paths).toEqual(["/probe"]);
});
