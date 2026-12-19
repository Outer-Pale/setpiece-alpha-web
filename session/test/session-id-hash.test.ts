import { createHash } from "node:crypto";
import { createChassisLogger } from "@outer-pale/chassis-core";
import { expect, test } from "vitest";
import { idHash, memorySessionStore } from "../src/sessions.ts";

test("idHash is the first 12 hex characters of the id's SHA-256", () => {
  // SHA-256("abc") = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
  expect(idHash("abc")).toBe("ba7816bf8f01");
  const id = "Zm9vYmFyLXNlc3Npb24taWQtdmFsdWUtMDEyMzQ1Njc4OQ";
  expect(idHash(id)).toBe(createHash("sha256").update(id).digest("hex").slice(0, 12));
});

test("touch keeps createdAt, ids stay unique, and an unknown (caller-supplied) id never reaches a log", () => {
  const lines: string[] = [];
  let now = 10;
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const sessions = memorySessionStore<number>({ logger, clock: () => now, idleMs: 1_800_000, absoluteMs: 36_000_000 });

  const ids = new Set<string>();
  for (let i = 0; i < 500; i += 1) ids.add(sessions.create(i).id);
  expect(ids.size).toBe(500);

  const s = sessions.create(-1);
  now = 99;
  expect(sessions.touch(s.id)).toBe(true);
  expect(sessions.get(s.id)).toMatchObject({ createdAt: 10, lastSeenAt: 99, data: -1 });

  const forged = "attacker-cookie-value-4b9e";
  expect(sessions.get(forged)).toBeUndefined();
  expect(sessions.touch(forged)).toBe(false);
  expect(sessions.destroy(forged)).toBe(false);
  expect(sessions.get("__proto__")).toBeUndefined();
  expect(sessions.touch("constructor")).toBe(false);

  const all = lines.join("");
  expect(all).not.toContain(forged);
  for (const id of ids) expect(all).not.toContain(id);
});
