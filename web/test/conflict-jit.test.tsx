// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplePage } from "../src/examples/example-page";
import { catalogue } from "../src/messages/catalogue";
import { conflictWords as cw } from "../src/messages/conflict-words";
import { fill, words } from "../src/messages/words";

// Independent checks of the edit-conflict flow (design/flow-conflict.md, OP-440)
// for branches and paths conflict.test.tsx does not walk: C6 on delete, C7 after
// an Apply or a Delete anyway, a failure that is not a conflict after the panel,
// an edit made inside the panel, and a 412 whose refetch carries the same ETag.
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const ID = "019b3a1e-0000-7000-8000-000000000001";

let answers: Response[];
let requests: Request[];
let queryClient: QueryClient;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string, retryable = false) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const example = (name: string, version: number) => json(200, { id: ID, name, version, access: { change: true, share: true } }, { etag: `"${version}"` });

beforeEach(() => {
  sessionStorage.clear();
  answers = [];
  requests = [];
  navigate.mockReset();
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("fetch", async (request: Request) => {
    requests.push(request);
    const next = answers.shift();
    if (next === undefined) throw new Error("fake fetch: no answer left");
    return next;
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const sent = (method: string) => requests.filter((r) => r.method === method);
const ifMatch = (method: string) => sent(method).map((r) => r.headers.get("if-match"));
const keys = (method: string) => sent(method).map((r) => r.headers.get("idempotency-key"));
const confirmDelete = (name: string) => fireEvent.click(screen.getAllByRole("button", { name }).at(-1)!);

async function openDetail() {
  answers.push(example("a", 1));
  render(
    <QueryClientProvider client={queryClient}>
      <ExamplePage id={ID} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: "a" });
}

/** A rename to "b" from version 1 while the example is now "c" at version 2: the panel is showing. */
async function staleRename() {
  await openDetail();
  press(words["action.rename"]);
  fireEvent.change(field(words["field.name"]), { target: { value: "b" } });
  answers.push(problem(412, "precondition-failed"), example("c", 2));
  press(words["action.save"]);
  await screen.findByText(fill(cw["conflict.body.rename"], { name: "c", version: 2 }));
}

async function staleDelete() {
  await openDetail();
  press(words["action.delete"]);
  answers.push(problem(412, "precondition-failed"), example("c", 2));
  confirmDelete(words["action.delete"]);
  await screen.findByRole("dialog", { name: cw["conflict.heading"] });
}

test("jit C6 delete: the read after a delete's 412 finds no example: Deleted, no text to copy, not the list", async () => {
  await openDetail();
  press(words["action.delete"]);
  answers.push(problem(412, "precondition-failed"), problem(404, "not-found"));
  confirmDelete(words["action.delete"]);
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(screen.getByText(cw["deleted.body"])).toBeTruthy();
  expect(screen.queryByLabelText(cw["deleted.yourText"])).toBeNull();
  expect(screen.queryByText(catalogue["not-found-or-no-access"]!.title)).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
  expect(requests.map((r) => r.method)).toEqual(["GET", "DELETE", "GET"]);
});

test("jit C7 after Apply: Apply my change that finds no example ends in Deleted with the typed name to copy", async () => {
  await staleRename();
  answers.push(problem(404, "not-found"));
  press(cw["conflict.apply"]);
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(field(cw["deleted.yourText"]).value).toBe("b");
  expect(field(cw["deleted.yourText"]).readOnly).toBe(true);
  expect(ifMatch("PATCH")).toEqual(['"1"', '"2"']);
  expect(requests.map((r) => r.method)).toEqual(["GET", "PATCH", "GET", "PATCH"]);
});

test("jit C7 after Delete anyway: a 404 ends in Deleted, not the list and not a failed row", async () => {
  await staleDelete();
  answers.push(problem(404, "not-found"));
  confirmDelete(cw["conflict.deleteAnyway"]);
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(navigate).not.toHaveBeenCalled();
  expect(ifMatch("DELETE")).toEqual(['"1"', '"2"']);
  expect(screen.queryByText(catalogue["not-found"]!.title)).toBeNull();
});

test("jit edit in panel: what the person types under Your change is what Apply sends, with the refetched ETag", async () => {
  await staleRename();
  fireEvent.change(field(cw["conflict.yourChange"]), { target: { value: "b2" } });
  answers.push(example("b2", 3), example("b2", 3)); // the change, then the refetch every change starts
  press(cw["conflict.apply"]);
  await screen.findByRole("heading", { level: 1, name: "b2" });
  expect(ifMatch("PATCH")).toEqual(['"1"', '"2"']);
  expect(await sent("PATCH")[1]!.json()).toEqual({ name: "b2" });
});

test("jit Apply then 503: the failed row shows, the text is kept, and Try again reuses Apply's key and the refetched ETag", async () => {
  await staleRename();
  answers.push(...Array.from({ length: 4 }, () => problem(503, "unavailable", true)));
  press(cw["conflict.apply"]);
  expect(await screen.findByText(catalogue["unavailable"]!.body)).toBeTruthy();
  expect(screen.getByDisplayValue("b")).toBeTruthy();
  answers.push(example("b", 3), example("b", 3));
  press(words["action.retry"]);
  await screen.findByRole("heading", { level: 1, name: "b" });
  const [first, ...applies] = keys("PATCH");
  expect(applies).toHaveLength(5); // Apply, the policy's three retries, Try again
  expect(new Set(applies).size).toBe(1);
  expect(applies[0]).not.toBe(first);
  expect(ifMatch("PATCH").slice(1)).toEqual(Array(5).fill('"2"'));
});

test("jit Keep it then Delete again: the dialog is the plain confirmation and sends the current ETag", async () => {
  await staleDelete();
  press(cw["conflict.keep"]);
  await screen.findByRole("heading", { level: 1, name: "c" });
  press(words["action.delete"]);
  expect(screen.getByRole("dialog", { name: words["delete.heading"] })).toBeTruthy();
  expect(screen.getByText(fill(words["delete.body"], { name: "c" }))).toBeTruthy();
  answers.push(json(200, { id: ID, version: 3 }), json(200, []));
  confirmDelete(words["action.delete"]);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/examples" }));
  expect(ifMatch("DELETE")).toEqual(['"1"', '"2"']);
  expect(new Set(keys("DELETE")).size).toBe(2);
});

test("jit same ETag: a 412 whose refetch carries the ETag that was sent still shows the conflict panel (malformed If-Match is C1)", async () => {
  await openDetail();
  press(words["action.rename"]);
  fireEvent.change(field(words["field.name"]), { target: { value: "b" } });
  answers.push(problem(412, "precondition-failed"), example("a", 1));
  press(words["action.save"]);
  expect(await screen.findByText(fill(cw["conflict.body.rename"], { name: "a", version: 1 }))).toBeTruthy();
  expect(field(cw["conflict.yourChange"]).value).toBe("b");
});
