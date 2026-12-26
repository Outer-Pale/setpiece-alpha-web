import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { expect } from "./test.ts";

/** The words of design/sign-in-pages.md, by Keycloak's message key. */
const words = new Map(
  [...readFileSync(new URL("../../design/sign-in-pages.md", import.meta.url), "utf8").matchAll(/^\| (\w+) \| (.+) \|$/gm)].map(
    ([, key, text]) => [key!, text!] as const,
  ),
);
export const word = (key: string) => {
  const text = words.get(key);
  if (text === undefined) throw new Error(`no words for ${key}`);
  return text;
};

export async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}
