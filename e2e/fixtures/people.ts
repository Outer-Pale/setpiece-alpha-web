import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The test people, from set-piece-project's keycloak/realm.test.json (OP-438 notes). */
export const people = {
  alice: "test-dev",
  bob: "test-dev-2",
  /** In no organisation. */
  noOrganisation: "test-no-org",
  /** In an organisation the platform doesn't list. */
  unknownTenant: "test-unknown",
} as const;

export type Person = keyof typeof people;

/** Kong's public address from the platform's scripts/up (PUBLIC_URL there). */
export const kongUrl = process.env.KONG_URL ?? "https://localhost:8443";

/** Every test person shares the one password the platform's secrets-init writes. */
export function password(): string {
  const dir = process.env.SETPIECE_DIR ?? "../../set-piece-project";
  return readFileSync(join(dir, "secrets", "keycloak_test_user_password"), "utf8");
}
