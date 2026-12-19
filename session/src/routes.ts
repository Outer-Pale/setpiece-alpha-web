import type { ChassisLogger } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { authRoutes } from "./auth/index.ts";
import type { Settings } from "./config.ts";
import type { SessionData, SessionStore } from "./sessions.ts";

/** What every route module gets: the settings, the process's one session store, the logger and the secret files. */
export interface RouteContext {
  logger: ChassisLogger;
  settings: Settings;
  sessions: SessionStore<SessionData>;
  secret(name: string): string;
}

/** Registers the helper's routes. Each issue adds its own module here (/auth in OP-430 and OP-436, /api later). */
export function registerRoutes(app: FastifyInstance, context: RouteContext): void {
  authRoutes(app, context);
}
