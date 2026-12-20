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

test("an http:// KONG_URL stops the process: the client secret and the unsigned ID token travel to it (OP-460)", async () => {
  const p = start("src/main.ts", { KONG_URL: "http://kong:8443" });
  const code = await p.exited;
  expect(code).not.toBe(0);
  expect(p.output()).toContain("/kongUrl");
});
