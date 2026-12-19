import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

// AN-04: the built page carries no inline script, no inline event handler and
// no outside origin, so it runs under `script-src 'self'` (OP-427).
const file = new URL("../dist/index.html", import.meta.url);

function page(): string {
  if (!existsSync(file)) throw new Error("dist/index.html is missing: run pnpm --filter web build first");
  return readFileSync(file, "utf8");
}

test("no inline script", () => {
  const scripts = page().match(/<script\b[^>]*>/gi) ?? [];
  for (const tag of scripts) expect(tag, "inline script").toMatch(/\ssrc=/i);
});

test("no on* attribute and no javascript: URL", () => {
  expect(page()).not.toMatch(/<[^>]*\son[a-z]+\s*=/i);
  expect(page()).not.toMatch(/javascript:/i);
});

test("no outside origin in any src or href", () => {
  expect(page()).not.toMatch(/\s(src|href)\s*=\s*["']?(https?:)?\/\//i);
});

test("the app is one same-origin module script", () => {
  expect(page()).toMatch(/<script type="module" crossorigin src="\/assets\/[^"]+\.js"><\/script>/);
});
