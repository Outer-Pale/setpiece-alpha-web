import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";

/** The platform's Keycloak (set-piece-project compose.base.yaml, Compose project `setpiece`). */
const KEYCLOAK = "setpiece-keycloak-1";

export type NewPerson = { username: string; email: string; password: string };

/** Makes a person as the README's "Deploy on Coolify" steps do: in the organisation, with a temporary password. With
 * `{ temporary: false }` they have already chosen their own. */
export function newPerson({ temporary = true } = {}): NewPerson {
  const id = randomUUID().slice(0, 8);
  const person = { username: `new-${id}`, email: `new-${id}@example.test`, password: randomUUID() };
  const dir = process.env.SETPIECE_DIR ?? "../../set-piece-project";
  const script = `
set -eu
kc=/opt/keycloak/bin/kcadm.sh
$kc config credentials --server http://localhost:8080 --realm master --user admin --password "$ADMIN_PASSWORD"
$kc create users -r setpiece -s username="$NEW_USERNAME" -s enabled=true -s emailVerified=true \
  -s firstName=New -s lastName=Person -s email="$EMAIL"
$kc set-password -r setpiece --username "$NEW_USERNAME" --new-password "$PASSWORD" ${temporary ? "--temporary" : ""}
user=$($kc get users -r setpiece -q username="$NEW_USERNAME" -q exact=true --fields id --format csv --noquotes)
org=$($kc get organizations -r setpiece -q search=Development -q exact=true --fields id --format csv --noquotes)
$kc create "organizations/$org/members" -r setpiece -b "\\"$user\\""
`;
  const env = {
    ADMIN_PASSWORD: readFileSync(join(dir, "secrets", "keycloak_admin_password"), "utf8"),
    NEW_USERNAME: person.username,
    EMAIL: person.email,
    PASSWORD: person.password,
  };
  const names = Object.keys(env).flatMap((name) => ["-e", name]);
  execFileSync("docker", ["exec", "-i", ...names, KEYCLOAK, "bash"], {
    input: script,
    env: { ...process.env, ...env },
    stdio: ["pipe", "ignore", "pipe"],
  });
  return person;
}

/** The test mailbox's API (Mailpit, started by the platform's .github/mail-probe; see e2e.yml). */
export const mailboxUrl = process.env.MAILBOX_URL;

/** Waits for the one email sent to an address and returns the link in it. */
export async function emailedLink(address: string): Promise<string> {
  type Found = { messages: { ID: string }[] };
  const search = `${mailboxUrl}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`;
  let found: Found = { messages: [] };
  await expect
    .poll(async () => {
      found = (await (await fetch(search)).json()) as Found;
      return found.messages.length;
    }, { message: `one email to ${address}` })
    .toBe(1);
  const message = await fetch(`${mailboxUrl}/api/v1/message/${found.messages[0]!.ID}`);
  const { Text } = (await message.json()) as { Text: string };
  const link = /https:\/\/\S+/.exec(Text)?.[0];
  if (!link) throw new Error(`no link in the email to ${address}: ${Text}`);
  return link;
}
