import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { submit } from "./keycloak.ts";
import { kcadm } from "./new-person.ts";
import { password, people, type Person } from "./people.ts";
import { expect } from "./test.ts";

/** The words of design/people-admin.md, "Words for two-step sign-in", by Keycloak's message key. */
const design = readFileSync(new URL("../../design/people-admin.md", import.meta.url), "utf8");
const words = new Map([...design.split("## Words for two-step sign-in")[1]!.split("\n## ")[0]!.matchAll(/^\| `(\w+)` \| (.+) \|$/gm)].map(([, key, text]) => [key!, text!]));
export const twoStepWord = (key: string) => {
  const text = words.get(key);
  if (text === undefined) throw new Error(`no words for ${key}`);
  return text;
};

/** An authenticator app on a phone. */
export class Phone {
  /** The half minute whose code was used last. Keycloak takes each code once. */
  private used = 0;

  constructor(private readonly key: string) {}

  /** The code it shows (RFC 6238), once it is one not used yet. */
  async code(): Promise<string> {
    const halfMinute = () => Math.floor(Date.now() / 30_000);
    while (halfMinute() === this.used) await new Promise((resolve) => setTimeout(resolve, 250));
    this.used = halfMinute();
    const count = Buffer.alloc(8);
    count.writeBigUInt64BE(BigInt(this.used));
    const mac = createHmac("sha1", this.key).update(count).digest();
    return String((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  }
}

/** A phone that scanned the code on Keycloak's set-up page. */
export async function scan(page: Page): Promise<Phone> {
  await expect(page.getByRole("heading", { name: twoStepWord("loginTotpTitle") })).toBeVisible();
  return new Phone(await page.locator("#totpSecret").inputValue());
}

/**
 * Signs a test person who is already signed in on this page in again with two steps, as an admin must (plan 3.6). Then their app
 * is taken away, as the operator does for a lost phone, so that the password alone signs them in for the other tests. This
 * page's session keeps the second step.
 */
export async function useTwoSteps(page: Page, who: Person): Promise<void> {
  await page.goto("/auth/login?return_to=/&two_step=1");
  await submit(page, { password: password() });
  const phone = await scan(page);
  await submit(page, { totp: await phone.code() });
  try {
    await page.waitForURL("/");
  } finally {
    takeAppAway(who);
  }
}

function takeAppAway(who: Person): void {
  kcadm(
    `
user=$($kc get users -r setpiece -q username="$WHO" -q exact=true --fields id --format csv --noquotes)
app=$($kc get "users/$user/credentials" -r setpiece --fields type,id --format csv --noquotes | sed -n 's/^otp,//p')
[ -z "$app" ] || $kc delete "users/$user/credentials/$app" -r setpiece`,
    { WHO: people[who] },
  );
}
