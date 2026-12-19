import { createChassisLogger } from "@outer-pale/chassis-core";
import { expect, test } from "vitest";
import { idHash, memorySessionStore } from "../src/sessions.ts";

function store() {
  const lines: string[] = [];
  let now = 1_000;
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const sessions = memorySessionStore<{ token: string }>({ logger, clock: () => now });
  return { sessions, lines, advance: (ms: number) => (now += ms) };
}

test("create gives a fresh 256-bit id and get returns the session", () => {
  const { sessions } = store();
  const a = sessions.create({ token: "t1" });
  const b = sessions.create({ token: "t2" });
  expect(a.id).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(a.id).not.toBe(b.id);
  expect(sessions.get(a.id)).toMatchObject({ data: { token: "t1" }, createdAt: 1_000, lastSeenAt: 1_000 });
  expect(sessions.get("unknown")).toBeUndefined();
});

test("touch moves lastSeenAt and destroy removes the session", () => {
  const { sessions, advance } = store();
  const s = sessions.create({ token: "t" });
  advance(5_000);
  expect(sessions.touch(s.id)).toBe(true);
  expect(sessions.get(s.id)?.lastSeenAt).toBe(6_000);
  expect(sessions.destroy(s.id)).toBe(true);
  expect(sessions.get(s.id)).toBeUndefined();
  expect(sessions.touch(s.id)).toBe(false);
  expect(sessions.destroy(s.id)).toBe(false);
});

test("logs carry the id's hash, never the id or the data", () => {
  const { sessions, lines } = store();
  const s = sessions.create({ token: "secret-token" });
  sessions.destroy(s.id);
  const all = lines.join("");
  expect(idHash(s.id)).toMatch(/^[0-9a-f]{12}$/);
  expect(all).toContain(idHash(s.id));
  expect(all).not.toContain(s.id);
  expect(all).not.toContain("secret-token");
  expect(lines.map((l) => (JSON.parse(l) as { event: string }).event)).toEqual(["session.created", "session.destroyed"]);
});
