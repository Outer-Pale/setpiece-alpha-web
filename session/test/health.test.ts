import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { afterEach, expect, test } from "vitest";
import { buildApp } from "../src/server.ts";

const logger = createChassisLogger({ service: "web-session", write: () => {} });
let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

async function app() {
  const lifecycle = createLifecycle();
  const a = await buildApp(logger, lifecycle);
  close = () => a.close();
  return { a, lifecycle };
}

test("/livez answers 200 from the start", async () => {
  const { a } = await app();
  expect((await a.inject("/livez")).statusCode).toBe(200);
});

test("/readyz answers 503 until ready, 200 when ready, 503 once draining", async () => {
  const { a, lifecycle } = await app();
  expect((await a.inject("/readyz")).statusCode).toBe(503);
  lifecycle.markReady();
  expect((await a.inject("/readyz")).statusCode).toBe(200);
  lifecycle.startDrain();
  const draining = await a.inject("/readyz");
  expect(draining.statusCode).toBe(503);
  expect(draining.json()).toEqual({ status: "draining" });
  expect((await a.inject("/livez")).statusCode).toBe(200);
});
