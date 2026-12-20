import { randomUUID } from "node:crypto";
import { expect, request, type APIRequestContext } from "@playwright/test";
import { kongUrl, password, people, type Person } from "./people.ts";

export type Example = { id: string; name: string; version: number };

/**
 * Set-up calls straight to sample through Kong, outside the browser, so a test can arrange data without
 * clicking through it. It signs in with the test realm's `setpiece-test` client (direct grants on) and
 * remembers each example it creates, so `dispose()` can delete them all.
 */
export class Api {
  private readonly made = new Map<string, number>();

  private constructor(
    private readonly http: APIRequestContext,
    readonly who: Person,
  ) {}

  static async as(who: Person): Promise<Api> {
    const token = await request.newContext({ baseURL: kongUrl, ignoreHTTPSErrors: true });
    const res = await token.post("/realms/setpiece/protocol/openid-connect/token", {
      form: { grant_type: "password", client_id: "setpiece-test", username: people[who], password: password() },
    });
    // A refused password must not be retried (Keycloak's brute-force lock), so this fails the test at once.
    expect(res.status(), `token for ${people[who]}: ${await res.text()}`).toBe(200);
    const { access_token } = (await res.json()) as { access_token: string };
    await token.dispose();
    const http = await request.newContext({
      baseURL: kongUrl,
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { authorization: `Bearer ${access_token}` },
    });
    return new Api(http, who);
  }

  async createExample(name = `e2e ${randomUUID().slice(0, 8)}`): Promise<Example> {
    const res = await this.http.post("/v1/examples", {
      data: { name },
      headers: { "idempotency-key": randomUUID() },
    });
    expect(res.status(), await res.text()).toBe(201);
    const example = (await res.json()) as Example;
    this.made.set(example.id, example.version);
    return example;
  }

  /** The examples this person can read, newest first (the API returns at most 50). */
  async listExamples(): Promise<Example[]> {
    const res = await this.http.get("/v1/examples");
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as Example[];
  }

  /** Deletes after the test an example made some other way, such as through the page. */
  adopt(id: string): void {
    this.made.set(id, 0);
  }

  async getExample(id: string): Promise<{ status: number; etag: string | undefined }> {
    const res = await this.http.get(`/v1/examples/${id}`);
    return { status: res.status(), etag: res.headers()["etag"] };
  }

  async deleteExample(id: string): Promise<void> {
    // Read the current version first: a test may have changed the example since it was made.
    const { status, etag } = await this.getExample(id);
    if (status !== 404) {
      expect(etag, `no ETag on example ${id}`).toBeTruthy();
      const res = await this.http.delete(`/v1/examples/${id}`, { headers: { "if-match": etag! } });
      expect(res.status(), await res.text()).toBe(200);
    }
    this.made.delete(id);
  }

  /** Tries to delete every example this helper made and is still there, closes the connection, then throws the
   * first failure, so one failed delete doesn't leave the rest behind. */
  async dispose(): Promise<void> {
    const failures: unknown[] = [];
    for (const id of [...this.made.keys()]) await this.deleteExample(id).catch((e: unknown) => failures.push(e));
    await this.http.dispose();
    if (failures.length) throw failures[0];
  }
}
