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
  /** Replaces the session's data (a refresh). False when there is no such session, so a late refresh can't revive one. */
  update(id: string, data: T): boolean;
  /** False when there was no such session. */
  destroy(id: string): boolean;
  /**
   * True when this process ended the session (destroyed or lapsed) within the last absoluteMs. False for an id it
   * never had, such as one from before a restart (OP-459).
   */
  ended(id: string): boolean;
  /** Stops the sweep. The drain calls it. */
  close(): void;
}

/** What logs carry in place of a session id: the first 12 hex characters of its SHA-256 (AN-03). */
export function idHash(id: string): string {
  return createHash("sha256").update(id).digest("hex").slice(0, 12);
}

/** How often lapsed sessions are swept out of memory. */
export const SWEEP_MS = 60_000;

/**
 * Sessions in memory: one process, lost on restart (AN-03). A session lapses once it is unused for idleMs or older
 * than absoluteMs: get() then deletes it and answers undefined, and a sweep drops lapsed ones nobody asks for.
 */
export function memorySessionStore<T>(options: {
  logger: Pick<ChassisLogger, "info">;
  idleMs: number;
  absoluteMs: number;
  clock?: () => number;
}): SessionStore<T> {
  const { logger, idleMs, absoluteMs } = options;
  const clock = options.clock ?? Date.now;
  const sessions = new Map<string, Session<T>>();
  /** Ids this process ended, with when; kept for absoluteMs, longer than any session could have lived. */
  const endedAt = new Map<string, number>();
  const lapsed = (s: Session<T>, now: number) => now - s.lastSeenAt > idleMs || now - s.createdAt > absoluteMs;
  const drop = (id: string, event: string) => {
    if (!sessions.delete(id)) return false;
    endedAt.set(id, clock());
    logger.info({ event, session: idHash(id) }, event === "session.lapsed" ? "session lapsed" : "session destroyed");
    return true;
  };
  const live = (id: string) => {
    const session = sessions.get(id);
    if (session === undefined) return undefined;
    if (lapsed(session, clock())) {
      drop(id, "session.lapsed");
      return undefined;
    }
    return session;
  };
  const sweep = setInterval(() => {
    const now = clock();
    for (const [id, session] of sessions) if (lapsed(session, now)) drop(id, "session.lapsed");
    // Insertion order is end order, so the oldest are at the front.
    for (const [id, at] of endedAt) {
      if (now - at <= absoluteMs) break;
      endedAt.delete(id);
    }
  }, SWEEP_MS);
  sweep.unref();
  return {
    create(data) {
      const id = randomBytes(32).toString("base64url");
      const now = clock();
      const session: Session<T> = { id, data, createdAt: now, lastSeenAt: now };
      sessions.set(id, session);
      logger.info({ event: "session.created", session: idHash(id) }, "session created");
      return session;
    },
    get: live,
    touch(id) {
      const session = live(id);
      if (session === undefined) return false;
      session.lastSeenAt = clock();
      return true;
    },
    update(id, data) {
      const session = live(id);
      if (session === undefined) return false;
      session.data = data;
      return true;
    },
    destroy: (id) => drop(id, "session.destroyed"),
    ended: (id) => {
      const at = endedAt.get(id);
      return at !== undefined && clock() - at <= absoluteMs;
    },
    close: () => clearInterval(sweep),
  };
}
