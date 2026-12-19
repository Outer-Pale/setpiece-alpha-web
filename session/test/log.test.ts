import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { expect, test } from "vitest";
import { buildApp } from "../src/server.ts";

const FIXED = ["time", "level", "msg", "service", "tenant", "trace_id", "span_id", "correlation_id", "event"];

test("a request's log line is one JSON object with the fixed fields, and no cookie value or query string", async () => {
  const lines: string[] = [];
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const app = buildApp(logger, createLifecycle());
  app.get("/probe", async () => ({ ok: true }));

  const cookie = "__Host-Http-setpiece_session=Zm9vYmFyLXNlc3Npb24taWQtdmFsdWU";
  const res = await app.inject({ url: "/probe?state=s7ate&code=c0de-value", headers: { cookie } });
  expect(res.statusCode).toBe(200);
  await app.close();

  const records = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  const request = records.find((r) => r["msg"] === "request completed");
  expect(request).toBeDefined();
  expect(Object.keys(request!).slice(0, FIXED.length)).toEqual(FIXED);
  expect(request).toMatchObject({ service: "web-session", method: "GET", path: "/probe", status: 200 });
  expect(request!["correlation_id"]).toEqual(expect.any(String));

  const all = lines.join("");
  for (const secret of ["Zm9vYmFyLXNlc3Npb24taWQtdmFsdWU", "c0de-value", "s7ate", "cookie"]) {
    expect(all).not.toContain(secret);
  }
});
