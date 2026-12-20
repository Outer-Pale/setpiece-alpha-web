import type { FastifyInstance } from "fastify";
import type { RouteContext } from "../routes.ts";
import { lapsed, sessionFrom } from "./cookie.ts";

/** GET /auth/me: who the person is, from the ID token kept at sign-in, or 401 `unauthenticated` (AF-04). */
export function meRoute(app: FastifyInstance, context: RouteContext): void {
  app.get("/auth/me", async (request, reply) => {
    const session = sessionFrom(request, context.sessions);
    if (session === undefined) return lapsed(reply);
    context.sessions.touch(session.id);
    return reply.header("cache-control", "no-store").send(session.data.profile);
  });
}
