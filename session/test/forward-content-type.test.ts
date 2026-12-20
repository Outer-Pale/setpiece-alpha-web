import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, test } from "vitest";
import { forwardRoutes } from "../src/api/forward.ts";
import { CSP } from "../src/headers.ts";
import { buildApp } from "../src/server.ts";
import { fakeKong } from "./fixtures/fake-kong.ts";

let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;
let base: string;

beforeEach(async () => {
  kong = await fakeKong();
  app = await buildApp(createChassisLogger({ service: "web-session", write: () => {} }), createLifecycle());
  forwardRoutes(app, { kongUrl: kong.url, tokenFor: async () => "tok-A", timeoutMs: 1000 });
  base = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterEach(async () => {
  await app.close();
  await kong.close();
});

function answerWith(contentType: string | undefined, body: string) {
  kong.answer((_req, res) => {
    res.writeHead(200, contentType === undefined ? {} : { "content-type": contentType }).end(body);
  });
}

test.each(["text/html; charset=utf-8", "image/svg+xml", "text/plain", "application/javascript", "TEXT/HTML"])(
  "a %s answer from Kong can't run on the helper's origin: sandboxed and an attachment",
  async (type) => {
    answerWith(type, "<script>alert(document.cookie)</script>");
    const res = await fetch(`${base}/api/v1/examples/x`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe(`${CSP}; sandbox`);
    expect(res.headers.get("content-disposition")).toBe("attachment");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  },
);

test("an answer with no content type is sandboxed too", async () => {
  answerWith(undefined, "<script>alert(1)</script>");
  const res = await fetch(`${base}/api/v1/examples/x`);
  expect(res.headers.get("content-security-policy")).toBe(`${CSP}; sandbox`);
  expect(res.headers.get("content-disposition")).toBe("attachment");
});

test.each(["application/json", "application/json; charset=utf-8", "application/problem+json", "Application/JSON"])(
  "a %s answer passes as it is, with the usual policy",
  async (type) => {
    answerWith(type, '{"items":[]}');
    const res = await fetch(`${base}/api/v1/examples`);
    expect(res.headers.get("content-type")).toBe(type);
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("content-disposition")).toBeNull();
    expect(await res.json()).toEqual({ items: [] });
  },
);

test("a 204 with no body gets no attachment header", async () => {
  kong.answer((_req, res) => res.writeHead(204).end());
  const res = await fetch(`${base}/api/v1/examples/x`, { method: "DELETE" });
  expect(res.status).toBe(204);
  expect(res.headers.get("content-disposition")).toBeNull();
});
