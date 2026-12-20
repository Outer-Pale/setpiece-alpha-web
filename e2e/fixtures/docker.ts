import { execFileSync } from "node:child_process";
import { expect } from "@playwright/test";

// Stops and starts the stack's containers by name for journeys 5 and 6 (OP-443). Direct `docker`, not the
// platform's scripts/failure-drill: the drill runs vitest files, and these tests only need one container down.

/** The platform's OpenFGA (set-piece-project compose.base.yaml, Compose project `setpiece`). */
export const OPENFGA = "setpiece-openfga-1";
/** The session helper (compose.alpha.yaml, Compose project `setpiece-alpha`). */
export const HELPER = "setpiece-alpha-session-1";

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8" }).trim();
}

export function stop(name: string): void {
  docker("stop", name);
}

export function restart(name: string): void {
  docker("restart", name);
}

/** Starts the container (a no-op when it runs) and waits until Docker calls it healthy. */
export async function startHealthy(name: string, timeout = 120_000): Promise<void> {
  docker("start", name);
  await expect
    .poll(() => docker("inspect", "--format", "{{.State.Health.Status}}", name), {
      message: `${name} healthy`,
      timeout,
      intervals: [500, 1000],
    })
    .toBe("healthy");
}
