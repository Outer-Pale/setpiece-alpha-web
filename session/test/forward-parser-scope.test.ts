import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { afterEach, expect, test } from "vitest";
import { guardFetchRoutes } from "../src/api/csrf.ts";
import { forwardRoutes } from "../src/api/forward.ts";
import { buildApp } from "../src/server.ts";

const logger = createChassisLogger({ service: "web-session", write: () => {} });
let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

test("the /api bytes-only body parser does not leak: other routes still get parsed JSON", async () => {
  const a = await buildApp(logger, createLifecycle());
  close = () => a.close();
  a.post("/before", async (request) => ({ isBuffer: Buffer.isBuffer(request.body), body: request.body }));
  guardFetchRoutes(a, "http://localhost:4000");
  forwardRoutes(a, { kongUrl: "http://127.0.0.1:9", tokenFor: async () => "lapsed" });
  a.post("/after", async (request) => ({ isBuffer: Buffer.isBuffer(request.body), body: request.body }));
  for (const url of ["/before", "/after"]) {
    const res = await a.inject({
      method: "POST",
      url,
      headers: { "content-type": "application/json" },
      payload: '{"a":1}',
    });
    expect(res.statusCode, url).toBe(200);
    expect(res.json(), url).toEqual({ isBuffer: false, body: { a: 1 } });
  }
  const bad = await a.inject({
    method: "POST",
    url: "/after",
    headers: { "content-type": "application/json" },
    payload: "{not json",
  });
  expect(bad.statusCode).toBe(400);
});
