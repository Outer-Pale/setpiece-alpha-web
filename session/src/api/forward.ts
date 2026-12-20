import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { sendProblem } from "../problem.ts";

/**
 * The person's access token for this request (18 Dec T2 review, D-5). "lapsed": there is no live session and
 * the implementation has already cleared the cookie. "unavailable": a token can't be had right now. `force`
 * asks for a fresh token; the refresh work (OP-436) uses it.
 */
export type TokenFor = (
  request: FastifyRequest,
  reply: FastifyReply,
  opts?: { force?: boolean },
) => Promise<string | "lapsed" | "unavailable">;

export interface ForwardOptions {
  /** Kong's origin, e.g. https://kong:8443. */
  kongUrl: string;
  tokenFor: TokenFor;
  /** Above Kong's 16 s service timeout, so Kong's own 504 arrives first, and below the 20 s drain deadline. */
  timeoutMs?: number;
}

/** Request headers sent upstream: a subset of what Kong keeps (set-piece-project platform/generate/lua/pre.lua). */
const REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "if-match",
  "if-none-match",
  "idempotency-key",
  "traceparent",
  "tracestate",
];

/** Response headers the web app needs. Set-Cookie, WWW-Authenticate and the rest stay at the helper. */
const RESPONSE_HEADERS = ["content-type", "etag", "location", "retry-after"];

/** The only paths forwarded, as R1's browser contract states them (RFC 10017 6.1.3.6: an allow-list). */
const ALLOWED_PATH = /^\/v1\/[A-Za-z0-9/_-]*$/;

/**
 * Kong's URL for a raw `/api/...` request URL, or undefined when the resolved URL isn't on Kong or its path isn't
 * on the allow-list. Judged after WHATWG resolution, which folds `..`, `%2e%2e` and `\`; string concatenation
 * keeps a `//host` inside the path.
 */
export function upstreamUrl(kongUrl: string, rawUrl: string): URL | undefined {
  let target: URL;
  try {
    target = new URL(kongUrl + rawUrl.slice("/api".length));
  } catch {
    return undefined;
  }
  return target.origin === new URL(kongUrl).origin && ALLOWED_PATH.test(target.pathname) ? target : undefined;
}

/**
 * `/api/*` to Kong with `/api` removed, the person's token added, and method, query and body unchanged (OP-431).
 * No retry: a failure is reported once, and the web app owns retries and idempotency keys. The CSRF check
 * (csrf.ts) runs before this route, so a refused request never reads the session or reaches Kong.
 */
export function forwardRoutes(app: FastifyInstance, options: ForwardOptions): void {
  const { kongUrl, tokenFor, timeoutMs = 17_000 } = options;
  // Encapsulated, so the bytes-only body parser applies to this route alone.
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", { parseAs: "buffer" }, (_request, body, done) => done(null, body));
    scope.route({
      method: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      url: "/api/*",
      exposeHeadRoute: false,
      handler: async (request, reply) => {
        const target = upstreamUrl(kongUrl, request.raw.url ?? "");
        if (target === undefined) return sendProblem(reply, 404, "not-found");
        const token = await tokenFor(request, reply);
        if (token === "lapsed") return sendProblem(reply, 401, "unauthenticated");
        if (token === "unavailable") return sendProblem(reply, 503, "unavailable", { retryable: true });

        const headers: Record<string, string> = { authorization: `Bearer ${token}` };
        for (const name of REQUEST_HEADERS) {
          const value = request.headers[name];
          if (typeof value === "string") headers[name] = value;
        }
        const path = target.pathname;
        let status: number;
        let body: Buffer;
        let upstream: Headers;
        try {
          const res = await fetch(target, {
            method: request.method,
            headers,
            body: request.method === "GET" ? undefined : (request.body as Uint8Array<ArrayBuffer> | undefined),
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
          });
          status = res.status;
          upstream = res.headers;
          body = Buffer.from(await res.arrayBuffer());
        } catch (error) {
          const timedOut = (error as Error).name === "TimeoutError";
          const cause = (error as { cause?: { code?: unknown } }).cause?.code;
          request.log.warn(
            { event: "session.forward.failed", path, cause: typeof cause === "string" ? cause : (error as Error).name },
            "forward to Kong failed",
          );
          return timedOut
            ? sendProblem(reply, 504, "gateway-timeout", { retryable: true })
            : sendProblem(reply, 503, "unavailable", { retryable: true });
        }

        reply.code(status);
        for (const name of RESPONSE_HEADERS) {
          const value = upstream.get(name);
          if (value === null) continue;
          reply.header(name, name === "location" && value.startsWith("/v1/") ? `/api${value}` : value);
        }
        return reply.send(body);
      },
    });
  });
}
