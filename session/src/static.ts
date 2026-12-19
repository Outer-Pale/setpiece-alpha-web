import fastifyStatic from "@fastify/static";
import { join, sep } from "node:path";
import type { FastifyInstance } from "fastify";

/** Where the image puts web/dist (session/Dockerfile). */
export const WEB_ROOT = new URL("../public/", import.meta.url).pathname;

/** Paths that are never the app's page: the helper's own routes and the hashed assets. */
const NOT_THE_PAGE = /^\/(?:api|auth|assets)(?:\/|$)/;

/**
 * Serves the built web app on the helper's origin. Hashed assets are cached for a year; index.html is never
 * cached, so a new build is picked up on the next load. Any other GET is the app's own route, so it gets
 * index.html (the SPA fallback); everything else is a 404 Problem.
 */
export async function serveWeb(app: FastifyInstance, root: string): Promise<void> {
  // Judged under the root, so a root that itself sits in a folder named assets doesn't cache index.html.
  const assets = join(root, "assets") + sep;
  await app.register(fastifyStatic, {
    root,
    wildcard: false,
    cacheControl: false,
    setHeaders: (reply, path) => {
      reply.header("cache-control", path.startsWith(assets) ? "public, max-age=31536000, immutable" : "no-cache");
    },
  });
  app.setNotFoundHandler(async (request, reply) => {
    const path = request.url.split("?", 1)[0] ?? "";
    if ((request.method === "GET" || request.method === "HEAD") && !NOT_THE_PAGE.test(path)) {
      return reply.sendFile("index.html");
    }
    return reply
      .code(404)
      .type("application/problem+json")
      .send({ type: "about:blank", title: "Not Found", status: 404, code: "not-found" });
  });
}
