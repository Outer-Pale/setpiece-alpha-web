// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplePage } from "../src/examples/example-page";
import { ExamplesPage } from "../src/examples/examples-page";
import { catalogue } from "../src/messages/catalogue";
import { shareWords } from "../src/messages/share-words";
import { fill, words } from "../src/messages/words";

// Share, remove access and access-aware actions (OP-441; design/flow-share.md,
// design/screens.md: Example detail, Share, Remove access dialog) through the
// real API layer and retry policy, with a fake fetch, so the keys and headers
// checked are the ones really sent.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const ID = "019b3a1e-0000-7000-8000-000000000001";
const BOB = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
const OWNER = { change: true, share: true };
const VIEWER = { change: false, share: false };

type Answer = Response | Error;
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
const read = (version: number, access = OWNER) => json(200, { id: ID, name: "Plan", version, access }, { etag: `"${version}"` });
const changed = (version: number) => json(200, { id: ID, name: "Plan", version }, { etag: `"${version}"` });

beforeEach(() => {
  answers = [];
  requests = [];
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("fetch", async (request: Request) => {
    requests.push(request);
    const next = answers.shift();
    if (next === undefined) throw new Error("fake fetch: no answer left");
    if (next instanceof Error) throw next;
    return await next;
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

test("viewer: 'Viewer', and no Rename, Delete, Share or Remove access in the DOM (A4)", async () => {
  await openDetail(VIEWER);
  expect(screen.getByText(words["access.viewer"])).toBeTruthy();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
  for (const name of [words["action.rename"], words["action.delete"], shareWords["share.submit"], shareWords["unshare.submit"]])
    expect(screen.queryByText(name)).toBeNull();
});

test("owner: 'Owner', and Rename, Delete, Share and Remove access", async () => {
  await openDetail();
  expect(screen.getByText(words["access.owner"])).toBeTruthy();
  for (const name of [words["action.rename"], words["action.delete"], shareWords["share.submit"], shareWords["unshare.submit"]])
    expect(screen.getByRole("button", { name })).toBeTruthy();
});

test("list: each row says Owner or Viewer", async () => {
  answers.push(
    json(200, [
      { id: ID, name: "Mine", version: 1, access: OWNER },
      { id: "019b3a1e-0000-7000-8000-000000000002", name: "Theirs", version: 4, access: VIEWER },
    ]),
  );
  show(<ExamplesPage />);
  const rows = await screen.findAllByRole("listitem");
  expect(rows.map((r) => r.textContent)).toEqual([`Mine ${words["access.owner"]}`, `Theirs ${words["access.viewer"]}`]);
});

test("share: the dialog's heading, field and both hints (S2)", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  expect(screen.getByRole("dialog", { name: shareWords["share.heading"] })).toBeTruthy();
  expect(screen.getByText(shareWords["share.hint.copy"])).toBeTruthy();
  expect(screen.getByText(shareWords["share.hint.check"])).toBeTruthy();
});

test.each(["", "bob", "1b4e28ba-2fa1-11d2-883f-0016d3cca42"])("share: %j is not a person id, and nothing is sent (S3)", async (typed) => {
  await openDetail();
  press(shareWords["share.submit"]);
  typeId(typed);
  pressInDialog(shareWords["share.submit"]);
  expect(await screen.findByText(shareWords["share.invalid"])).toBeTruthy();
  expect(sent("POST")).toHaveLength(0);
});

test("share: a trimmed, lowercased id is sent with If-Match and a key; the dialog closes with share.done and the new version (S5)", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  typeId(`  ${BOB.toUpperCase()} `);
  answers.push(changed(2), read(2));
  pressInDialog(shareWords["share.submit"]);
  expect(await screen.findByText(fill(shareWords["share.done"], { id: BOB }))).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  await screen.findByText(fill(words["example.version"], { version: 2 }));
  const [post] = sent("POST");
  expect(await post!.clone().json()).toEqual({ user: BOB });
  expect(post!.headers.get("if-match")).toBe('"1"');
  expect(post!.headers.get("idempotency-key")).toBeTruthy();
  // The example is read again after the change (the version moved).
  await waitFor(() => expect(requests.filter((r) => r.method === "GET")).toHaveLength(2));
});

test("share: the server's validation-failed on /user shows share.invalid under the field (S4)", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  typeId(BOB);
  answers.push(problem(400, "validation-failed", false, { errors: [{ pointer: "/user", detail: "pattern" }] }));
  pressInDialog(shareWords["share.submit"]);
  expect(await screen.findByText(shareWords["share.invalid"])).toBeTruthy();
});

test("share: unavailable after the automatic retries shows the catalogue row, keeps the id, and Retry reuses the key (S6)", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  typeId(BOB);
  answers.push(...Array.from({ length: 4 }, () => problem(503, "authz-unavailable", true)));
  pressInDialog(shareWords["share.submit"]);
  expect(await screen.findByText(catalogue["authz-unavailable"]!.title)).toBeTruthy();
  expect((screen.getByLabelText(shareWords["share.field"]) as HTMLInputElement).value).toBe(BOB);
  answers.push(changed(2), read(2));
  pressInDialog(shareWords["share.retry"]);
  expect(await screen.findByText(fill(shareWords["share.done"], { id: BOB }))).toBeTruthy();
  expect(new Set(sent("POST").map((r) => r.headers.get("idempotency-key"))).size).toBe(1);
  expect(sent("POST")).toHaveLength(5);
});

test("unshare: a failed revoke shows unshare.failed, and Retry sends the same key and If-Match; then unshare.done (U3, U2)", async () => {
  await openDetail();
  press(shareWords["unshare.submit"]);
  expect(screen.getByRole("dialog", { name: shareWords["unshare.heading"] })).toBeTruthy();
  expect(screen.getByText(shareWords["unshare.body"])).toBeTruthy();
  typeId(BOB);
  answers.push(...Array.from({ length: 4 }, () => problem(503, "authz-unavailable", true)));
  pressInDialog(shareWords["unshare.submit"]);
  expect(await screen.findByText(shareWords["unshare.failed"])).toBeTruthy();
  expect(screen.queryByText(catalogue["authz-unavailable"]!.title)).toBeNull();
  answers.push(changed(2), read(2));
  pressInDialog(shareWords["unshare.retry"]);
  expect(await screen.findByText(fill(shareWords["unshare.done"], { id: BOB }))).toBeTruthy();
  const deletes = sent("DELETE");
  expect(deletes).toHaveLength(5);
  expect(deletes[0]!.url).toContain(`/v1/examples/${ID}/viewers/${BOB}`);
  expect(new Set(deletes.map((r) => r.headers.get("idempotency-key"))).size).toBe(1);
  expect(new Set(deletes.map((r) => r.headers.get("if-match")))).toEqual(new Set(['"1"']));
});

test("unshare: out of time shows deadline-exceeded with no Retry, and Remove access again reuses the key and If-Match (U4)", async () => {
  await openDetail();
  press(shareWords["unshare.submit"]);
  typeId(BOB);
  answers.push(problem(504, "deadline-exceeded", false));
  pressInDialog(shareWords["unshare.submit"]);
  expect(await screen.findByText(catalogue["deadline-exceeded"]!.body)).toBeTruthy();
  expect(within(dialog()).queryByRole("button", { name: shareWords["unshare.retry"] })).toBeNull();
  answers.push(changed(2), read(2));
  pressInDialog(shareWords["unshare.submit"]);
  expect(await screen.findByText(fill(shareWords["unshare.done"], { id: BOB }))).toBeTruthy();
  const deletes = sent("DELETE");
  expect(deletes).toHaveLength(2);
  expect(new Set(deletes.map((r) => r.headers.get("idempotency-key"))).size).toBe(1);
  expect(new Set(deletes.map((r) => r.headers.get("if-match")))).toEqual(new Set(['"1"']));
});

test("unshare: Cancel sends nothing", async () => {
  await openDetail();
  press(shareWords["unshare.submit"]);
  typeId(BOB);
  pressInDialog(shareWords["share.cancel"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(requests).toHaveLength(1);
});

test("share: Cancel while saving, then share again: the second share is sent (review finding)", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  typeId(BOB);
  let release!: (r: Response) => void;
  const held = new Promise<Response>((resolve) => (release = resolve));
  answers.push(held as unknown as Response);
  pressInDialog(shareWords["share.submit"]);
  await waitFor(() => expect(sent("POST")).toHaveLength(1));
  pressInDialog(shareWords["share.cancel"]);
  answers.push(read(2));
  release(changed(2));
  await screen.findByText(fill(words["example.version"], { version: 2 }));
  press(shareWords["share.submit"]);
  typeId(BOB);
  answers.push(changed(3), read(3));
  pressInDialog(shareWords["share.submit"]);
  expect(await screen.findByText(fill(shareWords["share.done"], { id: BOB }))).toBeTruthy();
  expect(sent("POST")).toHaveLength(2);
});

// OP-444: a live region added together with its text is often not read out, so each one is in the page first.
test("share: the person id error and the done notice appear in live regions that were there before them (OP-444)", async () => {
  await openDetail();
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("");
  press(shareWords["share.submit"]);
  const error = document.getElementById("person-id-error")!;
  expect(error.getAttribute("aria-live")).toBe("polite");
  // Hidden while empty would take it out of the accessibility tree, the case this avoids (review finding).
  expect(error.className).not.toMatch(/hidden/);
  expect(error.textContent).toBe("");
  typeId("bob");
  pressInDialog(shareWords["share.submit"]);
  expect(await screen.findByText(shareWords["share.invalid"])).toBe(error);
  typeId(BOB);
  answers.push(changed(2), read(2));
  pressInDialog(shareWords["share.submit"]);
  expect(await screen.findByText(fill(shareWords["share.done"], { id: BOB }))).toBe(status);
});
