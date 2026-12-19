import type { FastifyInstance } from "fastify";

/**
 * The alpha's content policy (AN-04). It must equal web/csp.ts, which `vite preview` sends; test/static.test.ts
 * checks the two match. Scripts are same-origin only, with no inline script and no eval. style-src allows inline
 * styles because Radix adds a <style> element when a menu or dialog opens (research/R3-shell-and-kit.md).
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Puts the content policy, nosniff and the referrer policy on every response the helper sends. */
export function securityHeaders(app: FastifyInstance): void {
  app.addHook("onRequest", async (_request, reply) => {
    reply.headers({
      "content-security-policy": CSP,
      "x-content-type-options": "nosniff",
      // The sign-in callback's URL carries the code in its query string, so no page sends a Referer (AN-03).
      "referrer-policy": "no-referrer",
    });
  });
}
