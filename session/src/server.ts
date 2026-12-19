import {
  createChassisLogger,
  installDrain,
  lifecycle as sharedLifecycle,
  loadConfigOrExit,
  type ChassisLogger,
  type Lifecycle,
} from "@outer-pale/chassis-core";
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { CONFIG_FILE, Config } from "./config.ts";
import { healthRoutes } from "./health.ts";

export const SERVICE_NAME = "web-session";

/**
 * The Fastify app on the chassis logger. Fastify's own request log is off: it writes the full URL,
 * and the sign-in callback's query string carries the code (R1, AN-03). This one logs the path only,
 * and never a header, so no cookie value reaches a log line.
 */
export function buildApp(logger: ChassisLogger, lifecycle: Lifecycle): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger as FastifyBaseLogger,
    // The request id goes in the fixed field correlation_id.
    logController: new LogController({ disableRequestLogging: true, requestIdLogLabel: "correlation_id" }),
  });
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
  /** Adds routes before the server listens. Tests use it for a slow route. */
  routes?: (app: FastifyInstance) => void;
}

/** Loads settings (or prints every error and exits 1), starts the server, and drains on SIGTERM within 20 s. */
export async function run(options: RunOptions): Promise<FastifyInstance> {
  const { settings } = loadConfigOrExit({ schema: Config, file: CONFIG_FILE, env: options.env });
  const logger = createChassisLogger({ service: SERVICE_NAME, level: settings.logLevel });
  const app = buildApp(logger, sharedLifecycle);
  options.routes?.(app);
  sharedLifecycle.registerDrainer(() => drain(app));
  installDrain(logger, { lifecycle: sharedLifecycle });
  await app.listen({ port: settings.port, host: settings.host });
  sharedLifecycle.markReady();
  return app;
}
