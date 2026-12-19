import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const ROOT = new URL("..", import.meta.url).pathname;

export interface Started {
  child: ChildProcess;
  /** Everything the process wrote to stdout and stderr so far. */
  output: () => string;
  exited: Promise<number | null>;
}

/** Runs a TypeScript entry point under Node with the given environment added. */
export function start(entry: string, env: Record<string, string>): Started {
  const child = spawn(process.execPath, [entry], { cwd: ROOT, env: { ...process.env, ...env } });
  let out = "";
  child.stdout.on("data", (b: Buffer) => (out += b.toString()));
  child.stderr.on("data", (b: Buffer) => (out += b.toString()));
  const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
  return { child, output: () => out, exited };
}

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === "string") throw new Error("no port");
  return address.port;
}

/** Waits until `GET /readyz` answers 200. */
export async function waitReady(port: number, timeoutMs = 10_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/readyz`)).status === 200) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`not ready on ${port} within ${timeoutMs} ms`);
}

/**
 * What the helper needs on disk to start: its secret files and a tenants.yaml, in a temporary directory.
 * test/fixtures/slow-server.ts reads TEST_SECRETS_ROOT; TENANTS_FILE overrides the tenantsFile setting.
 */
export function startFiles(): Record<string, string> {
  const dir = mkdtempSync(join(tmpdir(), "web-session-"));
  writeFileSync(join(dir, "keycloak_alpha_web_secret"), "test-client-secret");
  writeFileSync(join(dir, "kong_tls.crt"), "not a certificate: tests use http");
  writeFileSync(join(dir, "tenants.yaml"), "tenants:\n  - alias: dev\n    name: Development\n");
  return { TEST_SECRETS_ROOT: dir, TENANTS_FILE: join(dir, "tenants.yaml") };
}
