import type { Lifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";

/**
 * The alive and ready routes (ADR 0028), hand-written because chassis-http's preset doesn't fit the helper (R1).
 * Probes run every few seconds, so they log only at warn and above.
 */
export function healthRoutes(app: FastifyInstance, lifecycle: Lifecycle): void {
  app.get("/livez", { logLevel: "warn" }, async () => ({ status: "alive" }));
  app.get("/readyz", { logLevel: "warn" }, async (_request, reply) =>
    lifecycle.ready && !lifecycle.draining
      ? { status: "ready" }
      : reply.code(503).send({ status: lifecycle.draining ? "draining" : "starting" }),
  );
}
