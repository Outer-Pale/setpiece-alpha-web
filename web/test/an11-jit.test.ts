import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

// OP-428: outside src/api only the index is public; deeper and type-only
// imports of the modules behind it are refused too.
const cwd = fileURLToPath(new URL("..", import.meta.url));
const eslint = new ESLint({ cwd });

async function an11Errors(code: string, filePath: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.message.includes("AN-11")).length;
}

test.each([
  ['import type { paths } from "@/api/generated/sample";\nexport type P = paths;', "src/routes/bad.tsx"],
  ['import { api } from "../../api/client";\nexport const a = api;', "src/routes/nested/bad.tsx"],
  ['import type { Example } from "@/api/hooks";\nexport type E = Example;', "src/routes/bad.tsx"],
])("%s outside src/api is refused", async (code, filePath) => {
  expect(await an11Errors(code, filePath)).toBe(1);
});

test("modules inside src/api may import each other", async () => {
  expect(await an11Errors('import type { paths } from "./generated/sample";\nexport type P = paths;', "src/api/hooks.ts")).toBe(0);
});
