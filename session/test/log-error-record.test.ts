import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { expect, test } from "vitest";
import { buildApp } from "../src/server.ts";

// Turning off Fastify's request logging must not also silence the record of a thrown error:
// a 500 should leave an error-level line, and that line must still carry no query string.
test("a thrown handler error leaves one error-level record, without the query string", async () => {
  const lines: string[] = [];
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const app = await buildApp(logger, createLifecycle());
  app.get("/boom", async () => {
    throw new Error("handler failed");
  });

  const res = await app.inject({ url: "/boom?code=c0de-value-5e1d" });
  expect(res.statusCode).toBe(500);
  await app.close();

  const records = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  const errors = records.filter((r) => r["level"] === "error" || r["level"] === "fatal");
  expect(errors.length).toBeGreaterThanOrEqual(1);
  expect(lines.join("")).not.toContain("c0de-value-5e1d");
});
