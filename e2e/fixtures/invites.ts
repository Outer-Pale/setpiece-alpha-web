import { randomUUID } from "node:crypto";
import { emailedLink, kcadm } from "./new-person.ts";

// Keycloak's own organisation invites, sent, resent and cancelled as Keycloak's admin. The `people` service will do
// this from plan 3.4; set-piece-project's docs/designs/invites.md says how.

const SEND = `$kc create "organizations/$org/members/invite-user" -r setpiece -h Content-Type=application/x-www-form-urlencoded \\
  -b "email=$EMAIL&firstName=New&lastName=Person"`;
const FIND = `invite=$($kc get "organizations/$org/invitations" -r setpiece -q email="$EMAIL" --fields id --format csv --noquotes)`;

export const newEmail = () => `invited-${randomUUID().slice(0, 8)}@example.test`;

/** Invites an address and returns the emailed link. */
export async function invite(email: string): Promise<string> {
  kcadm(SEND, { EMAIL: email });
  return emailedLink(email);
}

/** Resends an address's invite and returns the new link. */
export async function resend(email: string): Promise<string> {
  kcadm(`${FIND}\n$kc create "organizations/$org/invitations/$invite/resend" -r setpiece -b '{}'`, { EMAIL: email });
  return emailedLink(email, 2);
}

export function cancel(email: string): void {
  kcadm(`${FIND}\n$kc delete "organizations/$org/invitations/$invite" -r setpiece`, { EMAIL: email });
}

/** Invites an address with a link that lasts one second. How long is a setting of the realm, so it is put back after. */
export async function inviteForASecond(email: string): Promise<string> {
  kcadm(
    `
was=$($kc get realms/setpiece --fields actionTokenGeneratedByAdminLifespan --format csv --noquotes)
[ "$was" -gt 1 ] # an earlier run was cut off before it put the setting back: start the stack afresh
trap '$kc update realms/setpiece -s actionTokenGeneratedByAdminLifespan="$was"' EXIT
$kc update realms/setpiece -s actionTokenGeneratedByAdminLifespan=1
${SEND}`,
    { EMAIL: email },
  );
  return emailedLink(email);
}
