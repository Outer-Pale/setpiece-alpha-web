import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { context, propagation, trace } from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { expect, test } from "vitest";
import { buildApp } from "../src/server.ts";

test("a request gets a server span that continues the caller's traceparent, and its log line carries the trace id", async () => {
  // What chassis-core's register (NodeSDK) sets up, with spans kept in memory.
  const exporter = new InMemorySpanExporter();
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const lines: string[] = [];
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const app = await buildApp(logger, createLifecycle());
  app.get("/probe", async (request) => {
    request.log.info({ event: "test.inside" }, "inside the handler");
    return { ok: true };
  });

  const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
  const res = await app.inject({ url: "/probe?code=c0de", headers: { traceparent: `00-${traceId}-00f067aa0ba902b7-01` } });
  await app.close();
  expect(res.statusCode).toBe(200);

  const spans = exporter.getFinishedSpans();
  expect(spans.length).toBeGreaterThan(0);
  for (const span of spans) expect(span.spanContext().traceId).toBe(traceId);
  expect(JSON.stringify(spans.map((s) => s.attributes))).not.toContain("c0de");

  const inside = lines.map((l) => JSON.parse(l) as Record<string, unknown>).find((r) => r["event"] === "test.inside");
  expect(inside?.["trace_id"]).toBe(traceId);
});
