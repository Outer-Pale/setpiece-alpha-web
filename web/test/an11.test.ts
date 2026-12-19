import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

// AN-11: only src/api may make a request. Lints fixture code at real paths
// with the package's own config, so the rule is proven on every run (OP-427).
const cwd = fileURLToPath(new URL("..", import.meta.url));
const eslint = new ESLint({ cwd });

async function an11Errors(code: string, filePath: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.message.includes("AN-11")).length;
}

test.each([
  ['fetch("/x");', "fetch"],
  ['window.fetch("/x");', "window.fetch"],
  ['globalThis.fetch("/x");', "globalThis.fetch"],
  ["new XMLHttpRequest();", "XMLHttpRequest"],
  ['import createClient from "openapi-fetch";\ncreateClient();', "openapi-fetch"],
])("%s outside src/api is refused (%s)", async (code) => {
  expect(await an11Errors(code, "src/routes/bad.tsx")).toBe(1);
});

test("the same call inside src/api is allowed", async () => {
  expect(await an11Errors('fetch("/x");', "src/api/client.ts")).toBe(0);
});

// OP-428: outside src/api only the index is public, so no screen reaches the client.
test.each([
  'import { api } from "@/api/client";',
  'import { api } from "../api/client";',
  'import { exampleQuery } from "@/api/hooks";',
])("%s outside src/api is refused", async (code) => {
  expect(await an11Errors(code, "src/routes/bad.tsx")).toBe(1);
});

test.each(['import { useExample } from "@/api";', 'import { createQueryClient } from "./api";'])(
  "%s (the index) is allowed",
  async (code) => {
    const filePath = code.includes("./api") ? "src/main.tsx" : "src/routes/ok.tsx";
    expect(await an11Errors(code, filePath)).toBe(0);
  },
);
