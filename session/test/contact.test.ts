import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { contactLine } from "../src/contact.ts";
import { buildApp } from "../src/server.ts";
import { serveWeb } from "../src/static.ts";

// The operator's contact (People and access plan, 1.10; design/sign-in-pages.md, Contact): in the app's page and on
// the helper's sign-in failure page, as plain text. auth.test.ts covers the failure page with none set.
const CONTACT = `Zoë "Z" <b>Lee</b> & $& (z@example.com)`;
const ESCAPED = "Zoë &quot;Z&quot; &lt;b&gt;Lee&lt;/b&gt; &amp; $&amp; (z@example.com)";

let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

async function app(contact: string) {
  const root = mkdtempSync(join(tmpdir(), "web-dist-"));
  mkdirSync(join(root, "assets"));
  writeFileSync(join(root, "index.html"), "<!doctype html><html><head><title>alpha</title></head><body></body></html>");
  writeFileSync(join(root, "assets", "index-abc123.js"), "console.log(1)");
  const a = await buildApp(createChassisLogger({ service: "web-session", write: () => {} }), createLifecycle());
  await serveWeb(a, root, contact);
  close = () => a.close();
  return a;
}

test("every app path carries the contact, escaped, and stays an uncached page", async () => {
  const a = await app(CONTACT);
  for (const url of ["/", "/index.html", "/examples/123"]) {
    const res = await a.inject(url);
    expect(res.statusCode, url).toBe(200);
    expect(res.headers["content-type"], url).toMatch(/^text\/html/);
    expect(res.headers["cache-control"], url).toBe("no-cache");
    expect(res.body, url).toContain(`<meta name="support-contact" content="${ESCAPED}"></head>`);
  }
  expect((await a.inject("/assets/index-abc123.js")).headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  expect((await a.inject("/api/nope")).statusCode).toBe(404);
});

test("with no contact the page has none", async () => {
  expect((await (await app("")).inject("/")).body).not.toContain("support-contact");
});

test("the helper's own page shows the line escaped, or nothing when none is set", () => {
  expect(contactLine(CONTACT)).toBe(`<p>Need help? Contact ${ESCAPED}.</p>`);
  expect(contactLine("")).toBe("");
});
