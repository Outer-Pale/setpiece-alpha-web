import { createHash, randomBytes } from "node:crypto";
import type { ChassisLogger } from "@outer-pale/chassis-core";

/** One person's session. `data` holds what the sign-in work keeps (tokens), only ever in this process (AN-03). */
export interface Session<T> {
  readonly id: string;
  data: T;
  readonly createdAt: number;
  lastSeenAt: number;
}

/** Who the person is, from the ID token at sign-in: what /auth/me answers (18 Dec review contract). */
export interface Profile {
  /** The token's `sub`. */
  personId: string;
  name: string | null;
  email: string | null;
  /** The organisation's name, or its alias when tenants.yaml has no name for it. */
  organisation: string | null;
}

/** What the helper keeps per session (agreed with OP-436). No ID token: sign-out is back-channel (R1.3). */
export interface SessionData {
  accessToken: string;
  refreshToken: string;
  /** When the access token expires, in epoch ms. */
  expiresAt: number;
  profile: Profile;
}

export interface SessionStore<T> {
  /** A new session under a fresh 256-bit random id. */
  create(data: T): Session<T>;
  get(id: string): Session<T> | undefined;
  /** Marks the session as used now. False when there is no such session. */
  touch(id: string): boolean;
  /** False when there was no such session. */
  destroy(id: string): boolean;
}

/** What logs carry in place of a session id: the first 12 hex characters of its SHA-256 (AN-03). */
export function idHash(id: string): string {
  return createHash("sha256").update(id).digest("hex").slice(0, 12);
}

/** Sessions in memory: one process, lost on restart (AN-03). */
export function memorySessionStore<T>(options: {
  logger: Pick<ChassisLogger, "info">;
  clock?: () => number;
}): SessionStore<T> {
  const { logger } = options;
  const clock = options.clock ?? Date.now;
  const sessions = new Map<string, Session<T>>();
  return {
    create(data) {
      const id = randomBytes(32).toString("base64url");
      const now = clock();
      const session: Session<T> = { id, data, createdAt: now, lastSeenAt: now };
      sessions.set(id, session);
      logger.info({ event: "session.created", session: idHash(id) }, "session created");
      return session;
    },
    get: (id) => sessions.get(id),
    touch(id) {
      const session = sessions.get(id);
      if (session === undefined) return false;
      session.lastSeenAt = clock();
      return true;
    },
    destroy(id) {
      if (!sessions.delete(id)) return false;
      logger.info({ event: "session.destroyed", session: idHash(id) }, "session destroyed");
      return true;
    },
  };
}
