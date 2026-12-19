import type { ChassisLogger } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import type { SessionData, SessionStore } from "./sessions.ts";

/** What every route module gets: the process's one session store, the logger and the secret files. */
export interface RouteContext {
  logger: ChassisLogger;
  sessions: SessionStore<SessionData>;
  secret(name: string): string;
}

/** Registers the helper's routes. Each issue adds its own module here (/auth in OP-430 and OP-436, /api later). */
export const registerRoutes: (app: FastifyInstance, context: RouteContext) => void = () => {};
