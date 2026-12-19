import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";
import { ROOT } from "./process.ts";

// Records every module specifier resolved while src/telemetry.ts loads.
const PROBE = `
import { registerHooks } from "node:module";
const seen = [];
registerHooks({ resolve(spec, ctx, next) { seen.push(spec); return next(spec, ctx); } });
await import("./src/telemetry.ts");
process.stdout.write("SEEN" + JSON.stringify(seen) + "\\n");
process.exit(0);
`;

function load(extra: Record<string, string>): string[] {
  const env: Record<string, string | undefined> = { ...process.env, ...extra };
  if (!("OTEL_EXPORTER_OTLP_ENDPOINT" in extra)) delete env["OTEL_EXPORTER_OTLP_ENDPOINT"];
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", PROBE], { cwd: ROOT, env, encoding: "utf8", timeout: 20_000 });
  expect(r.status, r.stderr).toBe(0);
  const line = r.stdout.split("\n").find((l) => l.startsWith("SEEN"));
  expect(line, r.stdout + r.stderr).toBeDefined();
  return JSON.parse(line!.slice(4)) as string[];
}

test("telemetry.ts does not load the OpenTelemetry SDK when no Collector is configured", () => {
  const seen = load({});
  expect(seen.some((s) => s.includes("chassis-core/register") || s.includes("@opentelemetry"))).toBe(false);
});

test("telemetry.ts loads chassis-core's register when OTEL_EXPORTER_OTLP_ENDPOINT is set", () => {
  const seen = load({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:9" });
  expect(seen).toContain("@outer-pale/chassis-core/register");
}, 30_000);
