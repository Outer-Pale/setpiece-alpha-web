// Loaded with `node --import` before main.ts. Starts chassis-core's OpenTelemetry SDK, which sends
// traces and metrics over OTLP, only when a Collector is configured (ADR 0016).
if (process.env["OTEL_EXPORTER_OTLP_ENDPOINT"]) await import("@outer-pale/chassis-core/register");
