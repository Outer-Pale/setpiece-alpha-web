// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplePage } from "../src/examples/example-page";
import { catalogue } from "../src/messages/catalogue";
import { shareWords } from "../src/messages/share-words";
import { fill, words } from "../src/messages/words";

// Independent checks for OP-441 (share, remove access, access-aware actions),
// in the fake-fetch style of test/share.test.tsx. An answer may be a function,
// so a test can hold a read open and look at the page before it arrives.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const ID = "019b3a1e-0000-7000-8000-000000000001";
const BOB = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
const CAROL = "2c5f39cb-3ab2-42e3-994a-1127e4ddb538";
const OWNER = { change: true, share: true };

type Answer = Response | Error | (() => Promise<Response>);
let answers: Answer[];
let requests: Request[];
let queryClient: QueryClient;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string, retryable = false, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable, ...extra }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const read = (version: number, access: { change: boolean; share: boolean } = OWNER, name = "Plan") =>
  json(200, { id: ID, name, version, access }, { etag: `"${version}"` });
// A change answers without `access` (B5 is on reads only).
const changed = (version: number, name = "Plan") => json(200, { id: ID, name, version }, { etag: `"${version}"` });

beforeEach(() => {
  answers = [];
  requests = [];
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("fetch", async (request: Request) => {
    requests.push(request);
    const next = answers.shift();
    if (next === undefined) throw new Error("fake fetch: no answer left");
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next();
    return next;
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

const show = (ui: ReactNode) => render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const dialog = () => screen.getByRole("dialog");
const pressInDialog = (name: string) => fireEvent.click(within(dialog()).getByRole("button", { name }));
const typeId = (value: string) => fireEvent.change(screen.getByLabelText(shareWords["share.field"]), { target: { value } });
const sent = (method: string) => requests.filter((r) => r.method === method && r.url.includes("/viewers"));

async function openDetail(access = OWNER) {
  answers.push(read(1, access));
  show(<ExamplePage id={ID} />);
  await screen.findByRole("heading", { level: 1, name: "Plan" });
}

const ACTIONS = {
  rename: words["action.rename"],
  delete: words["action.delete"],
  share: shareWords["share.submit"],
  unshare: shareWords["unshare.submit"],
};

test.each([
  { access: { change: true, share: false }, shown: ["rename", "delete"], hidden: ["share", "unshare"] },
  { access: { change: false, share: true }, shown: ["share", "unshare"], hidden: ["rename", "delete"] },
] as const)("mixed access $access: each action follows its own flag, and the page says Owner", async ({ access, shown, hidden }) => {
  await openDetail(access);
  expect(screen.getByText(words["access.owner"])).toBeTruthy();
  for (const k of shown) expect(screen.getByRole("button", { name: ACTIONS[k] })).toBeTruthy();
  for (const k of hidden) expect(screen.queryByRole("button", { name: ACTIONS[k] })).toBeNull();
});

test("after a rename whose answer has no access, the page keeps Owner and its actions until the read comes back", async () => {
  await openDetail();
  press(words["action.rename"]);
  const field = within(dialog()).getByRole("textbox");
  fireEvent.change(field, { target: { value: "Plan B" } });
  let release!: (r: Response) => void;
  const held = new Promise<Response>((resolve) => (release = resolve));
  answers.push(changed(2, "Plan B"), () => held);
  fireEvent.click(within(dialog()).getByRole("button", { name: words["action.save"] }));
  // The dialog closes only once the refetch settles (afterChange awaits it), so
  // the page sits behind the open dialog here: look past aria-hidden.
  await screen.findByRole("heading", { level: 1, name: "Plan B", hidden: true });
  // The refetch is still held: what shows comes from the change answer plus the cached access.
  expect(screen.getByText(fill(words["example.version"], { version: 2 }))).toBeTruthy();
  expect(screen.getByText(words["access.owner"])).toBeTruthy();
  for (const name of Object.values(ACTIONS)) expect(screen.getByRole("button", { name, hidden: true })).toBeTruthy();
  release(read(2, OWNER, "Plan B"));
  await waitFor(() => expect(requests.filter((r) => r.method === "GET")).toHaveLength(2));
  expect(screen.getByText(words["access.owner"])).toBeTruthy();
});

test("a second share after one that worked sends the new ETag and a new key", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  typeId(BOB);
  answers.push(changed(2), read(2));
  pressInDialog(shareWords["share.submit"]);
  await screen.findByText(fill(shareWords["share.done"], { id: BOB }));
  await screen.findByText(fill(words["example.version"], { version: 2 }));
  await waitFor(() => expect(requests.filter((r) => r.method === "GET")).toHaveLength(2));
  press(shareWords["share.submit"]);
  typeId(CAROL);
  answers.push(changed(3), read(3));
  pressInDialog(shareWords["share.submit"]);
  await screen.findByText(fill(shareWords["share.done"], { id: CAROL }));
  const posts = sent("POST");
  expect(posts).toHaveLength(2);
  expect(posts[1]!.headers.get("if-match")).toBe('"2"');
  expect(posts[1]!.headers.get("idempotency-key")).not.toBe(posts[0]!.headers.get("idempotency-key"));
  expect(await posts[1]!.clone().json()).toEqual({ user: CAROL });
});

test("after a failed share, a different person id is a new action with a new key, not a reuse of the old one", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  typeId(BOB);
  answers.push(...Array.from({ length: 4 }, () => problem(503, "authz-unavailable", true)));
  pressInDialog(shareWords["share.submit"]);
  await screen.findByText(catalogue["authz-unavailable"]!.title);
  typeId(CAROL);
  answers.push(changed(2), read(2));
  pressInDialog(shareWords["share.submit"]);
  await screen.findByText(fill(shareWords["share.done"], { id: CAROL }));
  const posts = sent("POST");
  expect(posts).toHaveLength(5);
  expect(await posts[4]!.clone().json()).toEqual({ user: CAROL });
  expect(posts[4]!.headers.get("idempotency-key")).not.toBe(posts[0]!.headers.get("idempotency-key"));
});

test("unshare: the id is trimmed and lowercased in the path, and a server validation-failed on /params/user shows share.invalid (U1, U6)", async () => {
  await openDetail();
  press(shareWords["unshare.submit"]);
  typeId(` ${BOB.toUpperCase()}  `);
  answers.push(problem(400, "validation-failed", false, { errors: [{ pointer: "/params/user", detail: "pattern" }] }));
  pressInDialog(shareWords["unshare.submit"]);
  expect(await screen.findByText(shareWords["share.invalid"])).toBeTruthy();
  const [del] = sent("DELETE");
  expect(del!.url).toContain(`/v1/examples/${ID}/viewers/${BOB}`);
  expect(del!.headers.get("if-match")).toBe('"1"');
  expect(screen.queryByText(shareWords["unshare.failed"])).toBeNull();
});

test("share: a twin still running (409) is sent again with the same key and then shares (S7)", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  typeId(BOB);
  answers.push(problem(409, "idempotency-in-progress", false), changed(2), read(2));
  pressInDialog(shareWords["share.submit"]);
  expect(await screen.findByText(fill(shareWords["share.done"], { id: BOB }))).toBeTruthy();
  const posts = sent("POST");
  expect(posts).toHaveLength(2);
  expect(new Set(posts.map((r) => r.headers.get("idempotency-key"))).size).toBe(1);
});

test("unshare: a refused revoke shows the revoke-refused catalogue row, not unshare.failed (U5)", async () => {
  await openDetail();
  press(shareWords["unshare.submit"]);
  typeId(BOB);
  answers.push(problem(403, "revoke-refused", false));
  pressInDialog(shareWords["unshare.submit"]);
  expect(await within(dialog()).findByText(catalogue["revoke-refused"]!.title)).toBeTruthy();
  expect(screen.queryByText(shareWords["unshare.failed"])).toBeNull();
  expect(within(dialog()).queryByRole("button", { name: shareWords["unshare.retry"] })).toBeNull();
  expect(sent("DELETE")).toHaveLength(1);
});
