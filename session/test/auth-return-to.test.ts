import { expect, test } from "vitest";
import { safeReturnTo } from "../src/auth/login.ts";

const ORIGIN = "http://localhost:4000";

// A Location of "//host" is a protocol-relative URL: the browser leaves the helper's origin (AF-01).
test("dot segments that normalise to a protocol-relative path are refused", () => {
  for (const value of ["/.//evil.example", "/%2e//evil.example", "/a/..//evil.example", "/x/%2e%2e//evil.example/path"]) {
    const result = safeReturnTo(value, ORIGIN);
    expect(result, value).toMatch(/^\/(?!\/)/);
    expect(new URL(result, ORIGIN).origin, value).toBe(ORIGIN);
  }
});

test("paths that only start with the letters of auth or api are kept", () => {
  for (const value of ["/apiary", "/authors/3", "/examples/api", "/auth-help"]) {
    expect(safeReturnTo(value, ORIGIN), value).toBe(value);
  }
  for (const value of ["/api", "/auth", "/auth?x=1", "/api/"]) {
    expect(safeReturnTo(value, ORIGIN), value).toBe("/");
  }
});
