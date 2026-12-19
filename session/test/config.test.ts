import { expect, test } from "vitest";
import { start } from "./process.ts";

test("bad settings stop the process and list every error", async () => {
  const p = start("src/main.ts", { PORT: "not-a-port", LOG_LEVEL: "loud", HOST: "" });
  const code = await p.exited;
  expect(code).not.toBe(0);
  const out = p.output();
  expect(out).toContain("/port");
  expect(out).toContain("/logLevel");
  expect(out).toContain("/host");
});
