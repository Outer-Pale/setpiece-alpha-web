import type { ChassisLogger } from "@outer-pale/chassis-core";
import type { Static } from "typebox";
import type { FastifyInstance } from "fastify";
import { guardFetchRoutes } from "./api/csrf.ts";
import { forwardRoutes, type TokenFor } from "./api/forward.ts";
import type { Config } from "./config.ts";
import type { SessionData, SessionStore } from "./sessions.ts";

/** What every route module gets: the process's one session store, the logger and the secret files. */
export interface RouteContext {
  logger: ChassisLogger;
  sessions: SessionStore<SessionData>;
  secret(name: string): string;
  settings: Static<typeof Config>;
  /** The person's access token for a request (D-5); sign-in (OP-430) and refresh (OP-436) provide it. */
  tokenFor: TokenFor;
}

/** Registers the helper's routes. Each issue adds its own module here (/auth in OP-430 and OP-436). */
export function registerRoutes(app: FastifyInstance, context: RouteContext): void {
  // First, so the CSRF check reaches every fetch route registered after it (/api/*, /auth/me, /auth/logout).
  guardFetchRoutes(app, context.settings.origin);
  forwardRoutes(app, { kongUrl: context.settings.kongUrl, tokenFor: context.tokenFor });
}
