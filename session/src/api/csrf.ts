import type { FastifyInstance, FastifyReply, FastifyRequest, onRequestAsyncHookHandler } from "fastify";
import { sendProblem } from "../problem.ts";

/** The static custom header every fetch to the helper carries (R1, AN-02; RFC 10017 6.1.3.3). Only its presence is checked. */
export const CSRF_HEADER = "x-setpiece-csrf";

/** The routes the app reaches with fetch: the API forward, /auth/me and /auth/logout (R1's browser contract). */
function isFetchRoute(url: string): boolean {
  return url.startsWith("/api/") || url === "/auth/me" || url === "/auth/logout";
}

/**
 * Refuses a request without the custom header (any method), or one whose Origin isn't the helper's own
 * (any method but GET and HEAD, where a same-origin fetch sends no Origin). 403 Problem `forbidden`,
 * detail `csrf-header` or `origin` (18 Dec review's interface contract).
 */
export function csrfGuard(origin: string): onRequestAsyncHookHandler {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers[CSRF_HEADER] === undefined) {
      return sendProblem(reply, 403, "forbidden", { detail: "csrf-header" });
    }
    if (request.method !== "GET" && request.method !== "HEAD" && request.headers.origin !== origin) {
      return sendProblem(reply, 403, "forbidden", { detail: "origin" });
    }
  };
}

/**
 * Puts csrfGuard in front of every fetch route registered after this call, wherever it is registered. It runs
 * on the route's own path, not the request URL, so no spelling of a URL gets past it, and before the body is read.
 */
export function guardFetchRoutes(app: FastifyInstance, origin: string): void {
  const guard = csrfGuard(origin);
  app.addHook("onRoute", (route) => {
    if (!isFetchRoute(route.url)) return;
    const own = route.onRequest === undefined ? [] : Array.isArray(route.onRequest) ? route.onRequest : [route.onRequest];
    route.onRequest = [guard, ...own];
  });
}
