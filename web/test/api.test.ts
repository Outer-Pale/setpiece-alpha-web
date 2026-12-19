import { focusManager, MutationObserver, onlineManager, QueryObserver, type QueryClient, type UseMutationOptions } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as hooks from "../src/api/hooks";
import type { Etag } from "../src/api/etag";
import { startAction, type Action } from "../src/api/idempotency";
import { ApiError } from "../src/api/problem";
import { createQueryClient, shouldRetry } from "../src/api/retry";

// The client is built at import with the page's origin; node has none.
// vi.hoisted runs before the imports above.
vi.hoisted(() => vi.stubGlobal("location", new URL("http://alpha.test/")));

// The API layer against a fake fetch, through the real query client and its
// retry policy (OP-428 acceptance 1). Retries wait 0 ms here.
const ID = "0b7ff34c-8dbc-4402-b58d-4004440750ca";
const USER = "7df29aca-9a1b-4596-9dd3-e80391d7e97e";
const example = { id: ID, name: "First", version: 1 };

type Answer = Response | Error;
let answers: Answer[];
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
  const { data } = await queryClient.fetchQuery(hooks.exampleQuery(ID));
  // A10's call site: a renamed response field fails tsc here.
  expect(data.name).toBe("First");
  requests = [];
}

// The ETag of the read the person acted on, as useExample hands it over.
const v1 = '"v1"' as Etag;

function run<I, R>(options: UseMutationOptions<R, ApiError<I>, Action<I>>, input: I) {
  return new MutationObserver(queryClient, options).mutate(startAction(input));
}

test("every call goes to /api with the CSRF header and no tenant or identity header", async () => {
  await readDetail();
  answers.push(ok([example]));
  await queryClient.fetchQuery(hooks.examplesQuery());
  const [request] = requests;
  expect(request?.url).toBe("http://alpha.test/api/v1/examples");
  expect(request?.headers.get("x-setpiece-csrf")).toBe("1");
  const names = [...(request?.headers.keys() ?? [])];
  expect(names.filter((n) => /tenant|authorization|x-user|x-identity/i.test(n))).toEqual([]);
});

test("the detail keeps the ETag of its read", async () => {
  answers.push(ok(example, 'W/"7"'));
  const result = await queryClient.fetchQuery(hooks.exampleQuery(ID));
  expect(result).toEqual({ data: example, etag: 'W/"7"' });
});

test.each([
  ["PATCH", () => run(hooks.renameExampleMutation(queryClient), { id: ID, name: "Second", etag: v1 }), `/api/v1/examples/${ID}`],
  ["DELETE", () => run(hooks.deleteExampleMutation(queryClient), { id: ID, etag: v1 }), `/api/v1/examples/${ID}`],
  ["share", () => run(hooks.shareExampleMutation(queryClient), { id: ID, user: USER, etag: v1 }), `/api/v1/examples/${ID}/viewers`],
  ["unshare", () => run(hooks.unshareExampleMutation(queryClient), { id: ID, user: USER, etag: v1 }), `/api/v1/examples/${ID}/viewers/${USER}`],
])("%s sends If-Match from the cached ETag, an Idempotency-Key and the CSRF header", async (_name, change, path) => {
  await readDetail('"v1"');
  answers.push(ok({ ...example, version: 2 }, '"v2"'));
  await change();
  const request = requests[0];
  expect(new URL(request!.url).pathname).toBe(path);
  expect(request?.headers.get("if-match")).toBe('"v1"');
  expect(request?.headers.get("idempotency-key")).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  expect(request?.headers.get("x-setpiece-csrf")).toBe("1");
});

test("a change puts the ETag of its answer in the cached detail, for the next change", async () => {
  await readDetail('"v1"');
  answers.push(ok({ ...example, name: "Second", version: 2 }, '"v2"'), ok({ ...example, version: 3 }, '"v3"'));
  await run(hooks.renameExampleMutation(queryClient), { id: ID, name: "Second", etag: v1 });
  const cached = queryClient.getQueryData(hooks.exampleKeys.detail(ID)) as { etag: Etag } | undefined;
  expect(cached?.etag).toBe('"v2"');
  await run(hooks.shareExampleMutation(queryClient), { id: ID, user: USER, etag: cached!.etag });
  expect(requests.map((r) => r.headers.get("if-match"))).toEqual(['"v1"', '"v2"']);
});

test("a background refetch after the read does not change the If-Match: the stale change gets 412", async () => {
  await readDetail('"v1"');
  // Someone else renames; the detail refetches in the background and caches v2.
  answers.push(ok({ ...example, name: "Theirs", version: 2 }, '"v2"'));
  await queryClient.refetchQueries({ queryKey: hooks.exampleKeys.detail(ID) });
  requests = [];
  answers.push(problem(412, "precondition-failed"), ok({ ...example, name: "Theirs", version: 2 }, '"v2"'));
  const error = await run(hooks.renameExampleMutation(queryClient), { id: ID, name: "Mine", etag: v1 }).catch((e: unknown) => e);
  expect(error).toMatchObject({ kind: "conflict", intended: { name: "Mine" } });
  expect(requests[0]?.headers.get("if-match")).toBe('"v1"');
  // The conflict marks the detail stale so the conflict view reads the current record.
  expect(queryClient.getQueryState(hooks.exampleKeys.detail(ID))?.isInvalidated).toBe(true);
});

test("one create keeps one Idempotency-Key across three retries", async () => {
  answers.push(new TypeError("fetch failed"), new TypeError("fetch failed"), new TypeError("fetch failed"), json(201, example, { etag: '"v1"' }));
  const result = await run(hooks.createExampleMutation(queryClient), { name: "First" });
  expect(result).toEqual({ data: example, etag: '"v1"' });
  expect(requests).toHaveLength(4);
  const keys = new Set(requests.map((r) => r.headers.get("idempotency-key")));
  expect(keys.size).toBe(1);
  expect([...keys][0]).toMatch(/^[0-9a-f-]{36}$/);
});

test("a second create gets a new key", async () => {
  answers.push(json(201, example, { etag: '"v1"' }), json(201, { ...example, id: USER }, { etag: '"v1"' }));
  await run(hooks.createExampleMutation(queryClient), { name: "First" });
  await run(hooks.createExampleMutation(queryClient), { name: "First" });
  const [a, b] = requests.map((r) => r.headers.get("idempotency-key"));
  expect(a).not.toBe(b);
});

test("409 waits and retries with the same key, then 201", async () => {
  answers.push(problem(409, "conflict"), json(201, example, { etag: '"v1"' }));
  await run(hooks.createExampleMutation(queryClient), { name: "First" });
  expect(requests).toHaveLength(2);
  expect(requests[0]?.headers.get("idempotency-key")).toBe(requests[1]?.headers.get("idempotency-key"));
});

test.each([400, 403, 404])("a %i on the detail read stays one request through focus, reconnect and remount (A6, AF-24)", async (status) => {
  answers.push(problem(status, "x"));
  const observe = () => {
    const observer = new QueryObserver(queryClient, hooks.exampleQuery(ID));
    return { observer, stop: observer.subscribe(() => {}) };
  };
  const first = observe();
  await vi.waitFor(() => expect(first.observer.getCurrentResult().status).toBe("error"));
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  onlineManager.setOnline(false);
  onlineManager.setOnline(true);
  first.stop();
  const second = observe();
  await new Promise((resolve) => setTimeout(resolve, 20));
  second.stop();
  focusManager.setFocused(undefined);
  expect(requests).toHaveLength(1);
});

test("403 on a read is not retried", async () => {
  answers.push(problem(403, "forbidden"));
  const error = await queryClient.fetchQuery(hooks.exampleQuery(ID)).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ kind: "problem", status: 403, code: "forbidden", retryable: false });
  expect(requests).toHaveLength(1);
});

test("412 is not retried and comes back as a conflict carrying the intended change", async () => {
  await readDetail();
  answers.push(problem(412, "precondition-failed"));
  const error = await run(hooks.renameExampleMutation(queryClient), { id: ID, name: "Mine", etag: v1 }).catch((e: unknown) => e);
  expect(error).toMatchObject({ kind: "conflict", status: 412, intended: { id: ID, name: "Mine" } });
  expect(requests).toHaveLength(1);
});

test("422 is not retried and comes back as a bug report", async () => {
  answers.push(problem(422, "unprocessable"));
  const error = await run(hooks.createExampleMutation(queryClient), { name: "First" }).catch((e: unknown) => e);
  expect(error).toMatchObject({ kind: "bug", status: 422 });
  expect(requests).toHaveLength(1);
});

test("503 with retryable true is retried", async () => {
  answers.push(problem(503, "unavailable", true), ok(example, '"v1"'));
  const result = await queryClient.fetchQuery(hooks.exampleQuery(ID));
  expect(result.etag).toBe('"v1"');
  expect(requests).toHaveLength(2);
});

test("retries stop after three", async () => {
  answers.push(...Array.from({ length: 5 }, () => problem(503, "unavailable", true)));
  await expect(queryClient.fetchQuery(hooks.examplesQuery())).rejects.toMatchObject({ status: 503 });
  expect(requests).toHaveLength(4);
});

test("Kong's plain-JSON 429 becomes a typed 'unknown' error and is not retried", async () => {
  answers.push(json(429, { message: "API rate limit exceeded" }));
  const error = await queryClient.fetchQuery(hooks.examplesQuery()).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ kind: "unknown", status: 429, code: "unknown", problem: undefined });
  expect(requests).toHaveLength(1);
});

test("a Problem's errors[] are kept", async () => {
  const body = { type: "https://outer-pale.github.io/set-piece-project/problems/bad-request", title: "Bad", status: 400, code: "bad-request", retryable: false, errors: [{ pointer: "/name", detail: "too long" }] };
  answers.push(new Response(JSON.stringify(body), { status: 400, headers: { "content-type": "application/problem+json; charset=utf-8" } }));
  const error = await run(hooks.createExampleMutation(queryClient), { name: "x" }).catch((e: unknown) => e);
  expect(error).toMatchObject({ kind: "problem", code: "bad-request", errors: [{ pointer: "/name", detail: "too long" }] });
});

test("a network failure that never recovers is 'unreachable'", async () => {
  answers.push(...Array.from({ length: 4 }, () => new TypeError("fetch failed")));
  await expect(queryClient.fetchQuery(hooks.examplesQuery())).rejects.toMatchObject({ kind: "unreachable", code: "unreachable" });
  expect(requests).toHaveLength(4);
});

test.each([401, 403, 404, 412, 422, 428])("shouldRetry never retries %i, even when marked retryable", (status) => {
  expect(shouldRetry(0, new ApiError({ kind: "problem", status, code: "x", retryable: true }))).toBe(false);
});

test("a delete removes the cached detail and refreshes the list", async () => {
  await readDetail();
  answers.push(ok({ id: ID, version: 2 }));
  await run(hooks.deleteExampleMutation(queryClient), { id: ID, etag: v1 });
  expect(queryClient.getQueryData(hooks.exampleKeys.detail(ID))).toBeUndefined();
});
