import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { parse } from "yaml";
import type { RouteContext } from "../routes.ts";
import { callbackRoute } from "./callback.ts";
import { loginRoute, pendingSignIns } from "./login.ts";
import { logoutRoute } from "./logout.ts";
import { meRoute } from "./me.ts";

/** Alias to name, from set-piece-project's deploy/tenants.yaml (OP-415: no name in the realm's claim). */
function organisationNames(file: string): Map<string, string> {
  const doc = parse(readFileSync(file, "utf8")) as { tenants?: { alias?: unknown; name?: unknown }[] } | null;
  const names = new Map<string, string>();
  for (const t of doc?.tenants ?? []) {
    if (typeof t.alias === "string" && typeof t.name === "string") names.set(t.alias, t.name);
  }
  return names;
}

/** Sign-in: /auth/login, /auth/callback and /auth/me (OP-430); sign-out: /auth/logout (OP-436). */
export function authRoutes(app: FastifyInstance, context: RouteContext): void {
  const pending = pendingSignIns();
  loginRoute(app, context, pending);
  callbackRoute(app, context, pending, organisationNames(context.settings.tenantsFile));
  meRoute(app, context);
  logoutRoute(app, context);
}
