// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplePage } from "../src/examples/example-page";
import { catalogue } from "../src/messages/catalogue";
import { conflictWords as cw } from "../src/messages/conflict-words";
import { shareWords } from "../src/messages/share-words";
import { fill, words } from "../src/messages/words";

// The edit-conflict flow (design/flow-conflict.md, OP-440), branch by branch,
// through the real API layer with a fake fetch, so the If-Match and keys
// checked are the ones really sent.
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const ID = "019b3a1e-0000-7000-8000-000000000001";

let answers: (Response | Promise<Response>)[];
let requests: Request[];
let queryClient: QueryClient;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable: false }), {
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

/** Steps 1 to 4 of journey 4: a rename to "b" from version 1, while the example is now "c" at version 2. */
async function staleRename() {
  await openDetail();
  press(words["action.rename"]);
  fireEvent.change(field(words["field.name"]), { target: { value: "b" } });
  answers.push(problem(412, "precondition-failed"), example("c", 2));
  press(words["action.save"]);
  await screen.findByText(fill(cw["conflict.body.rename"], { name: "c", version: 2 }));
}

test("C1: after a 412 the panel shows the current name and version beside the person's edit", async () => {
  await staleRename();
  expect(screen.getByRole("heading", { name: cw["conflict.heading"] })).toBeTruthy();
  expect(field(cw["conflict.yourChange"]).value).toBe("b");
  expect(screen.queryByText(catalogue["precondition-failed"]!.body)).toBeNull(); // flow words win
  expect(requests.map((r) => r.method)).toEqual(["GET", "PATCH", "GET"]);
});

test("C1: Apply my change sends the PATCH again with the refetched ETag and a new key", async () => {
  await staleRename();
  answers.push(example("b", 3), example("b", 3)); // the change, then the refetch every change starts
  press(cw["conflict.apply"]);
  await screen.findByRole("heading", { level: 1, name: "b" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(ifMatch("PATCH")).toEqual(['"1"', '"2"']);
  const [first, again] = keys("PATCH");
  expect(again).toBeTruthy();
  expect(again).not.toBe(first);
  expect(await sent("PATCH")[1]!.json()).toEqual({ name: "b" });
  expect(screen.getByText(fill(words["example.version"], { version: 3 }))).toBeTruthy();
});

test("C1: Discard my change sends nothing and puts the current name in the field; Save then uses the current ETag", async () => {
  await staleRename();
  press(cw["conflict.discard"]);
  expect(requests).toHaveLength(3);
  expect(screen.queryByRole("heading", { name: cw["conflict.heading"] })).toBeNull();
  expect(field(words["field.name"]).value).toBe("c");
  fireEvent.change(field(words["field.name"]), { target: { value: "d" } });
  answers.push(example("d", 3), example("d", 3)); // the change, then the refetch every change starts
  press(words["action.save"]);
  await screen.findByRole("heading", { level: 1, name: "d" });
  expect(ifMatch("PATCH")).toEqual(['"1"', '"2"']);
});

test("C2: a stale Apply shows the panel again with the newer name and version", async () => {
  await staleRename();
  answers.push(problem(412, "precondition-failed"), example("e", 3));
  press(cw["conflict.apply"]);
  await screen.findByText(fill(cw["conflict.body.rename"], { name: "e", version: 3 }));
  expect(field(cw["conflict.yourChange"]).value).toBe("b");
  answers.push(example("b", 4), example("b", 4)); // the change, then the refetch every change starts
  press(cw["conflict.apply"]);
  await screen.findByRole("heading", { level: 1, name: "b" });
  expect(ifMatch("PATCH")).toEqual(['"1"', '"2"', '"3"']);
  expect(new Set(keys("PATCH")).size).toBe(3);
});

async function staleDelete() {
  await openDetail();
  press(words["action.delete"]);
  answers.push(problem(412, "precondition-failed"), example("c", 2));
  confirmDelete(words["action.delete"]);
  await screen.findByRole("dialog", { name: cw["conflict.heading"] });
}

test("C3: a stale delete asks again with the current name and version; Delete anyway uses the refetched ETag and a new key", async () => {
  await staleDelete();
  expect(screen.getByText(fill(cw["conflict.body.delete"], { name: "c", version: 2 }))).toBeTruthy();
  answers.push(json(200, { id: ID, version: 3 }), json(200, []));
  confirmDelete(cw["conflict.deleteAnyway"]);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/examples" }));
  expect(ifMatch("DELETE")).toEqual(['"1"', '"2"']);
  expect(new Set(keys("DELETE")).size).toBe(2);
});

test("C3: Keep it sends nothing and shows the example as it is now", async () => {
  await staleDelete();
  press(cw["conflict.keep"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("heading", { level: 1, name: "c" })).toBeTruthy();
  expect(requests.map((r) => r.method)).toEqual(["GET", "DELETE", "GET"]);
});

test("C6: the read after a 412 finds no example: Deleted, with the person's text to copy", async () => {
  await openDetail();
  press(words["action.rename"]);
  fireEvent.change(field(words["field.name"]), { target: { value: "b" } });
  answers.push(problem(412, "precondition-failed"), problem(404, "not-found"));
  press(words["action.save"]);
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(screen.getByText(cw["deleted.body"])).toBeTruthy();
  expect(field(cw["deleted.yourText"]).value).toBe("b");
  expect(field(cw["deleted.yourText"]).readOnly).toBe(true);
  expect(screen.getByRole("link", { name: cw["deleted.back"] }).getAttribute("href")).toBe("/examples");
  expect(screen.queryByText(catalogue["not-found-or-no-access"]!.title)).toBeNull();
  expect(Object.keys(sessionStorage).filter((k) => k.includes("rename"))).toEqual([]);
});

test("C7: a rename that finds no example ends in Deleted with no extra read", async () => {
  await openDetail();
  press(words["action.rename"]);
  fireEvent.change(field(words["field.name"]), { target: { value: "b" } });
  answers.push(problem(404, "not-found"));
  press(words["action.save"]);
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(field(cw["deleted.yourText"]).value).toBe("b");
  expect(requests.map((r) => r.method)).toEqual(["GET", "PATCH"]);
});

test("C7: a delete that finds no example ends in Deleted, with no text to copy", async () => {
  await openDetail();
  press(words["action.delete"]);
  answers.push(problem(404, "not-found"));
  confirmDelete(words["action.delete"]);
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(screen.queryByLabelText(cw["deleted.yourText"])).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
  expect(requests.map((r) => r.method)).toEqual(["GET", "DELETE"]);
});

test("C8: a 428 is the app's bug: the catalogue row, never the conflict panel, no Try again", async () => {
  await openDetail();
  press(words["action.rename"]);
  fireEvent.change(field(words["field.name"]), { target: { value: "b" } });
  answers.push(problem(428, "precondition-required"));
  press(words["action.save"]);
  expect(await screen.findByText(catalogue["precondition-required"]!.body)).toBeTruthy();
  expect(screen.queryByRole("heading", { name: cw["conflict.heading"] })).toBeNull();
  expect(screen.queryByRole("button", { name: words["action.retry"] })).toBeNull();
  expect(field(words["field.name"]).value).toBe("b");
});

const BOB = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
const inDialog = (name: string) => fireEvent.click(screen.getAllByRole("button", { name }).at(-1)!);

/** Opens Share or Remove access, types Bob's id and sends it against version 1, while the example is now "c" at version 2. */
async function stalePerson(open: string, submit: string) {
  await openDetail();
  press(open);
  fireEvent.change(field(shareWords["share.field"]), { target: { value: BOB } });
  answers.push(problem(412, "precondition-failed"), example("c", 2));
  inDialog(submit);
  await screen.findByRole("dialog", { name: cw["conflict.heading"] });
}

test.each([
  ["C4 share", shareWords["share.submit"], cw["conflict.body.share"], cw["conflict.shareAnyway"], "POST"],
  ["C5 remove access", shareWords["unshare.submit"], cw["conflict.body.unshare"], cw["conflict.removeAnyway"], "DELETE"],
])("%s: a 412 asks again with the id kept; the anyway button uses the refetched ETag and a new key", async (_, submit, body, anyway, method) => {
  await stalePerson(submit, submit);
  expect(screen.getByText(fill(body, { id: BOB }))).toBeTruthy();
  expect(field(shareWords["share.field"]).value).toBe(BOB);
  expect(screen.queryByText(catalogue["precondition-failed"]!.body)).toBeNull();
  answers.push(example("c", 3), example("c", 3));
  inDialog(anyway);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(ifMatch(method)).toEqual(['"1"', '"2"']);
  expect(new Set(keys(method)).size).toBe(2);
});

test("C4: Cancel closes the dialog and sends nothing", async () => {
  await stalePerson(shareWords["share.submit"], shareWords["share.submit"]);
  press(cw["conflict.cancel"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(requests.map((r) => r.method)).toEqual(["GET", "POST", "GET"]);
});

test("C6: the read after a share's 412 finds no example: Deleted", async () => {
  await openDetail();
  press(shareWords["share.submit"]);
  fireEvent.change(field(shareWords["share.field"]), { target: { value: BOB } });
  answers.push(problem(412, "precondition-failed"), problem(404, "not-found"));
  inDialog(shareWords["share.submit"]);
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(screen.queryByLabelText(cw["deleted.yourText"])).toBeNull();
});

test("C7: a remove access that finds no example ends in Deleted with no extra read", async () => {
  await openDetail();
  press(shareWords["unshare.submit"]);
  fireEvent.change(field(shareWords["share.field"]), { target: { value: BOB } });
  answers.push(problem(404, "not-found"));
  inDialog(shareWords["unshare.submit"]);
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(requests.map((r) => r.method)).toEqual(["GET", "DELETE"]);
});

test("C6: a 404 on the detail read while a rename is under way is Deleted, whichever reaches the page first", async () => {
  await openDetail();
  press(words["action.rename"]);
  fireEvent.change(field(words["field.name"]), { target: { value: "b" } });
  let answer!: (response: Response) => void;
  answers.push(new Promise<Response>((resolve) => (answer = resolve)), problem(404, "not-found"));
  press(words["action.save"]);
  await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
  await queryClient.refetchQueries({ queryKey: ["examples", "detail", ID] });
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  expect(field(cw["deleted.yourText"]).value).toBe("b");
  answer(problem(412, "precondition-failed"));
});

test("after a conflict is settled, a later 404 on the page is Example not available, not Deleted", async () => {
  await staleDelete();
  press(cw["conflict.keep"]);
  answers.push(problem(404, "not-found"));
  await queryClient.refetchQueries({ queryKey: ["examples", "detail", ID] });
  await screen.findByText(catalogue["not-found-or-no-access"]!.title);
  expect(screen.queryByRole("heading", { name: cw["deleted.heading"] })).toBeNull();
});
