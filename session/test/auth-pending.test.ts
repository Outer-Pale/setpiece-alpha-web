import { expect, test } from "vitest";
import { pendingSignIns, SIGN_IN_TTL_MS } from "../src/auth/login.ts";

const entry = { verifier: "v", nonce: "n", returnTo: "/" };

test("a pending sign-in is taken once, and not after SIGN_IN_TTL_MS", () => {
  let now = 1_000_000;
  const pending = pendingSignIns(() => now);
  pending.add("fresh", entry);
  pending.add("stale", entry);
  now += SIGN_IN_TTL_MS - 1;
  expect(pending.take("fresh")).toMatchObject(entry);
  expect(pending.take("fresh")).toBeUndefined();
  now += 1;
  expect(pending.take("stale")).toBeUndefined();
  // A later sign-in still works after the earlier ones lapsed.
  pending.add("later", entry);
  now += SIGN_IN_TTL_MS - 1;
  expect(pending.take("later")).toMatchObject(entry);
});

test("sign-ins in flight are bounded: a flood of /auth/login drops the oldest, keeps the newest", () => {
  const now = 5_000_000;
  const pending = pendingSignIns(() => now);
  const total = 20_001;
  for (let i = 0; i < total; i++) pending.add(`s${i}`, entry);
  expect(pending.take("s0")).toBeUndefined();
  expect(pending.take(`s${total - 1}`)).toMatchObject(entry);
  expect(pending.take(`s${total - 2}`)).toMatchObject(entry);
});
