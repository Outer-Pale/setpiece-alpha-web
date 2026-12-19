import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { expect, test } from "vitest";
import { buildApp } from "../src/server.ts";

const CODE = "c0de-value-9f3a";
const STATE = "st4te-value-71b2";
const COOKIE_VALUE = "c29tZS1zZXNzaW9uLWlkLXZhbHVlLWhlcmU";
const QUERY = `?code=${CODE}&state=${STATE}`;

async function harness() {
  const lines: string[] = [];
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const app = await buildApp(logger, createLifecycle());
  app.get("/boom", async () => {
    throw new Error("handler failed");
  });
  const records = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  return { app, lines, records };
}

const headers = { cookie: `__Host-Http-setpiece_session=${COOKIE_VALUE}` };

test("an unknown route (the callback before it exists) logs its path only, with no query string or cookie", async () => {
  const { app, lines, records } = await harness();
  const res = await app.inject({ url: `/auth/callback${QUERY}`, headers });
  expect(res.statusCode).toBe(404);
  await app.close();

  const done = records().filter((r) => r["msg"] === "request completed");
  expect(done).toHaveLength(1);
  expect(done[0]).toMatchObject({ path: "/auth/callback", status: 404 });
  const all = lines.join("");
  for (const secret of [CODE, STATE, COOKIE_VALUE]) expect(all).not.toContain(secret);
});

test("a handler that throws logs its path only, with no query string or cookie, on any log line", async () => {
  const { app, lines, records } = await harness();
  const res = await app.inject({ url: `/boom${QUERY}`, headers });
  expect(res.statusCode).toBe(500);
  await app.close();

  const done = records().filter((r) => r["msg"] === "request completed");
  expect(done).toHaveLength(1);
  expect(done[0]).toMatchObject({ path: "/boom", status: 500 });
  const all = lines.join("");
  for (const secret of [CODE, STATE, COOKIE_VALUE]) expect(all).not.toContain(secret);
});
