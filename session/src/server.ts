import {
  createChassisLogger,
  installDrain,
  installReporter,
  lifecycle as sharedLifecycle,
  loadConfigOrExit,
  reportException,
  type ChassisLogger,
  type Lifecycle,
} from "@outer-pale/chassis-core";
import { STATUS_CODES } from "node:http";
import { FastifyOtelInstrumentation } from "@fastify/otel";
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { CONFIG_FILE, Config, SECRETS } from "./config.ts";
import { securityHeaders } from "./headers.ts";
import { healthRoutes } from "./health.ts";
import { tokenForRequest } from "./auth/refresh.ts";
import { registerRoutes, type RouteContext } from "./routes.ts";
import { memorySessionStore, type SessionData } from "./sessions.ts";
import { serveWeb, WEB_ROOT } from "./static.ts";

export const SERVICE_NAME = "web-session";

/**
 * The Fastify app on the chassis logger. Fastify's own request log is off: it writes the full URL,
 * and the sign-in callback's query string carries the code (R1, AN-03). This one logs the path only,
 * and never a header, so no cookie value reaches a log line.
 *
 * `trustedProxies` (config.ts) decides request.ip, the browser's address, which the helper names to Kong
 * for its per-address speed limit: Fastify takes the last X-Forwarded-For address that isn't a trusted proxy's.
 */
export async function buildApp(logger: ChassisLogger, lifecycle: Lifecycle, trustedProxies = ""): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: trustedProxies === "" ? false : trustedProxies,
    loggerInstance: logger as FastifyBaseLogger,
    // The request id goes in the fixed field correlation_id.
    logController: new LogController({ disableRequestLogging: true, requestIdLogLabel: "correlation_id" }),
  });
  // A server span per request, continuing the caller's traceparent, as chassis-http does (ADR 0016). It records
  // only when telemetry.ts has started the SDK; log lines inside a request then carry its trace_id. The span's
  // url.path drops the query string, like the log line, and the health probes get no span.
  await app.register(
    new FastifyOtelInstrumentation({
      ignorePaths: (route) => route.url === "/livez" || route.url === "/readyz",
      requestHook: (span, request) => span.setAttribute("url.path", request.url.split("?", 1)[0] ?? ""),
    }).plugin(),
  );
  app.addHook("onResponse", async (request, reply) => {
    request.log.info(
      {
        method: request.method,
        path: request.url.split("?", 1)[0],
        status: reply.statusCode,
        duration_ms: Math.round(reply.elapsedTime),
      },
      "request completed",
    );
  });
  // Fastify's error log is off with its request log, and its default reply carries the error's message.
  // An unexpected failure gets one chassis exception record and a 500 with no detail (ADR 0017).
  app.setErrorHandler(async (error, request, reply) => {
    const code = (error as { statusCode?: unknown }).statusCode;
    const status = typeof code === "number" && code >= 400 && code < 600 ? code : 500;
    if (status >= 500) {
      reportException(logger, error, { event: "session.request.failed", contextKind: "request", correlationId: request.id });
    }
    return reply
      .code(status)
      .type("application/problem+json")
      .send({ type: "about:blank", title: STATUS_CODES[status] ?? "Error", status, code: status >= 500 ? "internal" : "bad-request" });
  });
  securityHeaders(app);
  healthRoutes(app, lifecycle);
  return app;
}

/**
 * Stops accepting connections and resolves once the requests in flight have finished. close() drops only
 * the keep-alive connections idle at that moment; a connection whose request finishes later stays open
 * and would hold the drain to its deadline, so idle connections are dropped again until close() resolves.
 */
async function drain(app: FastifyInstance): Promise<void> {
  const sweep = setInterval(() => app.server.closeIdleConnections(), 100);
  try {
    await app.close();
  } finally {
    clearInterval(sweep);
  }
}

export interface RunOptions {
  env: Readonly<Record<string, string | undefined>>;
  /** Adds routes after registerRoutes, before the server listens. Tests use it for a slow route. */
  routes?: (app: FastifyInstance, context: RouteContext) => void;
  /** Where the secret files are; /run/secrets/chassis when left out. Tests pass a temporary directory. */
  secretsRoot?: string;
}

/** Loads settings (or prints every error and exits 1), starts the server, and drains on SIGTERM within 20 s. */
export async function run(options: RunOptions): Promise<FastifyInstance> {
  const config = loadConfigOrExit({ schema: Config, file: CONFIG_FILE, env: options.env, secrets: SECRETS,
    ...(options.secretsRoot === undefined ? {} : { secretsRoot: options.secretsRoot }),
  });
  const { settings } = config;
  const secrets = Object.fromEntries(SECRETS.map((name) => [name, config.secret(name)]));
  const logger = createChassisLogger({ service: SERVICE_NAME, level: settings.logLevel, secrets });
  installReporter(logger);
  const app = await buildApp(logger, sharedLifecycle, settings.trustedProxies);
  // The one session store of the process, shared by every route that signs in, refreshes or signs out.
  const sessions = memorySessionStore<SessionData>({
    logger,
    idleMs: settings.sessionIdleSeconds * 1000,
    absoluteMs: settings.sessionMaxSeconds * 1000,
  });
  const shared = { logger, settings, sessions, secret: (name: string) => config.secret(name) };
  const context: RouteContext = { ...shared, tokenFor: tokenForRequest(shared) };
  registerRoutes(app, context);
  options.routes?.(app, context);
  await serveWeb(app, WEB_ROOT, settings.supportContact);
  sharedLifecycle.registerDrainer(async () => {
    await drain(app);
    sessions.close();
  });
  installDrain(logger, { lifecycle: sharedLifecycle });
  await app.listen({ port: settings.port, host: settings.host });
  sharedLifecycle.markReady();
  return app;
}
