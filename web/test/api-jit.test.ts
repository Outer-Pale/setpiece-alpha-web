import { MutationObserver, type QueryClient, type UseMutationOptions } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { call } from "../src/api/client";
import * as hooks from "../src/api/hooks";
import type { Etag } from "../src/api/etag";
import { startAction, type Action } from "../src/api/idempotency";
import { ApiError } from "../src/api/problem";
import { createQueryClient } from "../src/api/retry";

// The client is built at import with the page's origin; node has none.
vi.hoisted(() => vi.stubGlobal("location", new URL("http://alpha.test/")));

// Independent tests of the API layer (OP-428) against a fake fetch.
const ID = "0b7ff34c-8dbc-4402-b58d-4004440750ca";
const USER = "7df29aca-9a1b-4596-9dd3-e80391d7e97e";
const example = { id: ID, name: "First", version: 1 };

let answers: (Response | Error)[];
let requests: Request[];
let queryClient: QueryClient;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string, retryable = false) =>
  new Response(JSON.stringify({ type: "https://outer-pale.github.io/set-piece-project/problems/" + code, title: code, status, code, retryable }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const ok = (body: unknown, etag?: string) => json(200, body, etag ? { etag } : {});

beforeEach(() => {
  answers = [];
  requests = [];
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("fetch", async (request: Request) => {
    requests.push(request);
    const next = answers.shift();
    if (next === undefined) throw new Error("fake fetch: no answer left");
    if (next instanceof Error) throw next;
    return next;
  });
});
afterEach(() => vi.unstubAllGlobals());

async function readDetail(etag = '"v1"') {
  answers.push(ok(example, etag));
  await queryClient.fetchQuery(hooks.exampleQuery(ID));
  requests = [];
}

// The ETag of the read the person acted on, as useExample hands it over.
const v1 = '"v1"' as Etag;

function run<I, R>(options: UseMutationOptions<R, ApiError<I>, Action<I>>, input: I) {
  return new MutationObserver(queryClient, options).mutate(startAction(input));
}

test("a cancelled call throws the cancellation itself, not an unreachable ApiError", async () => {
  const controller = new AbortController();
  controller.abort();
  const cause = new DOMException("aborted", "AbortError");
  const cancelled = await call(() => Promise.reject(cause), { signal: controller.signal }).catch((e: unknown) => e);
  expect(cancelled).toBe(cause);

  const failed = await call(() => Promise.reject(new TypeError("fetch failed"))).catch((e: unknown) => e);
  expect(failed).toBeInstanceOf(ApiError);
  expect(failed).toMatchObject({ kind: "unreachable", code: "unreachable", status: undefined });
});

test("a retried change keeps one Idempotency-Key and the If-Match of its read", async () => {
  await readDetail('"v1"');
  answers.push(new TypeError("fetch failed"), problem(409, "conflict"), ok({ ...example, name: "Second", version: 2 }, '"v2"'));
  const result = await run(hooks.renameExampleMutation(queryClient), { id: ID, name: "Second", etag: v1 });
  expect(result.etag).toBe('"v2"');
  expect(requests).toHaveLength(3);
  expect(new Set(requests.map((r) => r.headers.get("idempotency-key"))).size).toBe(1);
  expect(requests.map((r) => r.headers.get("if-match"))).toEqual(['"v1"', '"v1"', '"v1"']);
  expect(requests.every((r) => r.headers.get("x-setpiece-csrf") === "1")).toBe(true);
});

test("a detail answered without an ETag fails as a typed error and is not retried", async () => {
  answers.push(ok(example), ok(example), ok(example), ok(example));
  const error = await queryClient.fetchQuery(hooks.exampleQuery(ID)).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ code: "missing-etag" });
  expect(requests).toHaveLength(1);
});

test("retryable: true in a body that is not application/problem+json is not trusted", async () => {
  answers.push(json(503, { code: "unavailable", status: 503, retryable: true }), ok([example]));
  const error = await queryClient.fetchQuery(hooks.examplesQuery()).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ kind: "unknown", status: 503, retryable: false, problem: undefined });
  expect(requests).toHaveLength(1);
});

test.each([
  ["DELETE", () => run(hooks.deleteExampleMutation(queryClient), { id: ID, etag: v1 }), { id: ID }],
  ["share", () => run(hooks.shareExampleMutation(queryClient), { id: ID, user: USER, etag: v1 }), { id: ID, user: USER }],
  ["unshare", () => run(hooks.unshareExampleMutation(queryClient), { id: ID, user: USER, etag: v1 }), { id: ID, user: USER }],
])("412 on %s is a conflict carrying the intended change, not retried", async (_name, change, intended) => {
  await readDetail();
  answers.push(problem(412, "precondition-failed"), ok(example, '"v2"'));
  const error = await change().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ kind: "conflict", status: 412, code: "precondition-failed", intended });
  expect(requests).toHaveLength(1);
});

test("a create posts JSON to /api with the CSRF header and no tenant or identity header", async () => {
  answers.push(json(201, example, { etag: '"v1"' }));
  await run(hooks.createExampleMutation(queryClient), { name: "First" });
  const [request] = requests;
  expect(request?.method).toBe("POST");
  expect(request?.url).toBe("http://alpha.test/api/v1/examples");
  expect(request?.headers.get("x-setpiece-csrf")).toBe("1");
  expect(request?.headers.get("content-type")).toMatch(/^application\/json/);
  expect(await request?.json()).toEqual({ name: "First" });
  const names = [...(request?.headers.keys() ?? [])];
  expect(names.filter((n) => /tenant|authorization|x-user|x-identity/i.test(n))).toEqual([]);
});
