import { createChassisLogger } from "@outer-pale/chassis-core";
import { expect, test, vi } from "vitest";
import { idHash, memorySessionStore, SWEEP_MS } from "../src/sessions.ts";

function store() {
  const lines: string[] = [];
  let now = 1_000;
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const sessions = memorySessionStore<{ token: string }>({ logger, clock: () => now, idleMs: 1_800_000, absoluteMs: 36_000_000 });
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

test("a session unused for more than the idle limit lapses: get answers undefined and the entry is gone", () => {
  const { sessions, lines, advance } = store();
  const s = sessions.create({ token: "t" });
  advance(1_800_000);
  expect(sessions.get(s.id)).toBeDefined(); // exactly at the limit: still live
  advance(1);
  expect(sessions.get(s.id)).toBeUndefined();
  expect(sessions.touch(s.id)).toBe(false);
  expect(sessions.destroy(s.id)).toBe(false); // already deleted by the lapse
  expect(lines.map((l) => (JSON.parse(l) as { event: string }).event)).toEqual(["session.created", "session.lapsed"]);
});

test("a session touched every 1000 s still lapses past the absolute limit", () => {
  const { sessions, advance } = store();
  const s = sessions.create({ token: "t" });
  for (let t = 1_000_000; t <= 36_000_000; t += 1_000_000) {
    advance(1_000_000);
    expect(sessions.touch(s.id)).toBe(true);
  }
  advance(1);
  expect(sessions.get(s.id)).toBeUndefined();
});

test("update replaces the data of a live session only, so a late refresh can't bring one back", () => {
  const { sessions, advance } = store();
  const s = sessions.create({ token: "old" });
  expect(sessions.update(s.id, { token: "new" })).toBe(true);
  expect(sessions.get(s.id)?.data).toEqual({ token: "new" });
  sessions.destroy(s.id);
  expect(sessions.update(s.id, { token: "late" })).toBe(false);
  expect(sessions.get(s.id)).toBeUndefined();
  const lapsing = sessions.create({ token: "x" });
  advance(1_800_001);
  expect(sessions.update(lapsing.id, { token: "late" })).toBe(false);
});

test("the sweep drops lapsed sessions nobody asks for, and close stops it", () => {
  vi.useFakeTimers();
  try {
    const lines: string[] = [];
    const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
    const sessions = memorySessionStore<number>({ logger, idleMs: 1_000, absoluteMs: 10_000 });
    sessions.create(1);
    vi.advanceTimersByTime(SWEEP_MS - 500);
    sessions.create(2); // 500 ms old at the sweep, within the idle limit
    vi.advanceTimersByTime(500);
    const events = () => lines.map((l) => (JSON.parse(l) as { event: string }).event);
    expect(events().filter((e) => e === "session.lapsed")).toHaveLength(1);
    sessions.close();
    vi.advanceTimersByTime(SWEEP_MS * 5);
    expect(events().filter((e) => e === "session.lapsed")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
