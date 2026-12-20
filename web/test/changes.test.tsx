// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { CreateDialog } from "../src/examples/create-dialog";
import { ExamplePage } from "../src/examples/example-page";
import { NAME_MAX, NAME_MIN } from "../src/examples/name-form";
import { catalogue } from "../src/messages/catalogue";
import { fill, words } from "../src/messages/words";

// Create, rename and delete (OP-437; design/screens.md: Create, Rename dialog,
// Delete confirmation) through the real API layer and retry policy, with a
// fake fetch, so the keys and headers checked are the ones really sent.
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const ID = "019b3a1e-0000-7000-8000-000000000001";

type Answer = Response | Error | Promise<Response>;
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
const example = (name: string, version: number) => json(200, { id: ID, name, version, access: { change: true, share: true } }, { etag: `"${version}"` });
const offline = () => new TypeError("Failed to fetch");

beforeEach(() => {
  sessionStorage.clear(); // no draft left by the last test (OP-433)
  answers = [];
  requests = [];
  navigate.mockReset();
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("fetch", async (request: Request) => {
    requests.push(request);
    const next = answers.shift();
    if (next === undefined) throw new Error("fake fetch: no answer left");
    if (next instanceof Error) throw next;
    return next;
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

const show = (ui: ReactNode) => render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
const nameField = () => screen.getByLabelText(words["field.name"]) as HTMLInputElement;
const type = (value: string) => fireEvent.change(nameField(), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const keys = (method: string) => requests.filter((r) => r.method === method).map((r) => r.headers.get("idempotency-key"));

function openCreate() {
  show(<CreateDialog />);
  press(words["action.create"]);
  expect(screen.getByRole("dialog", { name: words["create.heading"] })).toBeTruthy();
}
const submitCreate = () => fireEvent.click(screen.getAllByRole("button", { name: words["action.create"] }).at(-1)!);

test("name limits equal the contract's Name schema", () => {
  const yaml = readFileSync(resolve(import.meta.dirname, "../../contracts/sample/openapi.yaml"), "utf8");
  const limits = [...yaml.matchAll(/name:\n\s+maxLength: (\d+)\n\s+minLength: (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  expect(limits.length).toBeGreaterThan(0);
  for (const limit of limits) expect(limit).toEqual([NAME_MAX, NAME_MIN]);
});

test("create: typing shows the Name field, Create and Cancel; Cancel closes with no call", () => {
  openCreate();
  expect(nameField().value).toBe("");
  press(words["action.cancel"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(requests).toHaveLength(0);
});

test.each([
  ["empty", "", words["field.name.required"]],
  ["201 characters", "x".repeat(201), fill(words["field.name.too-long"], { max: 200 })],
])("create: an %s name is refused before any call", async (_, value, message) => {
  openCreate();
  type(value);
  submitCreate();
  expect(await screen.findByText(message)).toBeTruthy();
  expect(nameField().getAttribute("aria-invalid")).toBe("true");
  expect(requests).toHaveLength(0);
});

test("create: sends the name with the CSRF header and a key, then opens the new example", async () => {
  answers.push(json(201, { id: ID, name: "a", version: 1 }, { etag: '"1"', location: `/v1/examples/${ID}` }), json(200, []));
  openCreate();
  type("x".repeat(200));
  submitCreate();
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/examples/$id", params: { id: ID } }));
  const [post] = requests;
  expect(post?.method).toBe("POST");
  expect(new URL(post!.url).pathname).toBe("/api/v1/examples");
  expect(await post!.json()).toEqual({ name: "x".repeat(200) });
  expect(post!.headers.get("x-setpiece-csrf")).toBe("1");
  expect(post!.headers.get("idempotency-key")).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("create: saving shows busy, and a double-click on Create calls the API once", async () => {
  let answer!: (response: Response) => void;
  answers.push(new Promise<Response>((resolve) => (answer = resolve)));
  openCreate();
  type("a");
  submitCreate();
  submitCreate();
  const busy = await screen.findByRole("button", { name: words["action.busy"] });
  expect((busy as HTMLButtonElement).disabled).toBe(true);
  expect(busy.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(busy);
  expect(keys("POST")).toHaveLength(1);
  answers.push(json(200, []));
  answer(json(201, { id: ID, name: "a", version: 1 }, { etag: '"1"' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(keys("POST")).toHaveLength(1);
});

test("create: a network failure keeps the name, and Try again sends the same Idempotency-Key", async () => {
  answers.push(offline(), offline(), offline(), offline());
  openCreate();
  type("a");
  submitCreate();
  expect(await screen.findByText(catalogue["no-connection"]!.title)).toBeTruthy();
  expect(nameField().value).toBe("a");
  answers.push(json(201, { id: ID, name: "a", version: 1 }, { etag: '"1"' }), json(200, []));
  press(words["action.retry"]);
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  const sent = keys("POST");
  expect(sent).toHaveLength(5); // the first try, the policy's three retries, Try again
  expect(new Set(sent).size).toBe(1);
});

test("create: after a failure, Create with the same name reuses the key and a changed name gets a new one", async () => {
  answers.push(problem(503, "unavailable", false), problem(503, "unavailable", false));
  openCreate();
  type("a");
  submitCreate();
  expect(await screen.findByText(catalogue["unavailable"]!.title)).toBeTruthy();
  submitCreate();
  await waitFor(() => expect(keys("POST")).toHaveLength(2));
  await screen.findByText(catalogue["unavailable"]!.title);
  answers.push(json(201, { id: ID, name: "b", version: 1 }, { etag: '"1"' }), json(200, []));
  type("b");
  submitCreate();
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  const [first, again, changed] = keys("POST");
  expect(again).toBe(first);
  expect(changed).not.toBe(first);
});

test("create: the server's validation-failed on /name shows next to the field", async () => {
  answers.push(problem(400, "validation-failed", false, { errors: [{ pointer: "/name", detail: "must not be blank" }] }));
  openCreate();
  type("a");
  submitCreate();
  expect(await screen.findByText(catalogue["validation-failed"]!.body)).toBeTruthy();
  expect(nameField().getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByText("must not be blank")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("create: a 422 is the app's bug: the report row, no Try again", async () => {
  answers.push(problem(422, "idempotency-key-reused"));
  openCreate();
  type("a");
  submitCreate();
  expect(await screen.findByText(catalogue["idempotency-key-reused"]!.body)).toBeTruthy();
  expect(screen.queryByRole("button", { name: words["action.retry"] })).toBeNull();
  expect(requests).toHaveLength(1);
  answers.push(json(201, { id: ID, name: "a", version: 1 }, { etag: '"1"' }));
  submitCreate();
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  const [first, again] = keys("POST");
  expect(again).not.toBe(first); // a bug is not retried with its key
});

async function openDetail() {
  answers.push(example("a", 1));
  show(<ExamplePage id={ID} />);
  await screen.findByRole("heading", { level: 1, name: "a" });
}

test("rename: starts from the current name, sends If-Match and a key, and shows the new name", async () => {
  await openDetail();
  press(words["action.rename"]);
  expect(nameField().value).toBe("a");
  answers.push(example("b", 2), example("b", 2));
  type("b");
  press(words["action.save"]);
  await screen.findByRole("heading", { level: 1, name: "b" });
  expect(screen.queryByRole("dialog")).toBeNull();
  const patch = requests.find((r) => r.method === "PATCH")!;
  expect(new URL(patch.url).pathname).toBe(`/api/v1/examples/${ID}`);
  expect(patch.headers.get("if-match")).toBe('"1"');
  expect(patch.headers.get("idempotency-key")).toBeTruthy();
  expect(await patch.json()).toEqual({ name: "b" });
});

test("rename: an invalid name is refused before any call", async () => {
  await openDetail();
  press(words["action.rename"]);
  type("");
  press(words["action.save"]);
  expect(await screen.findByText(words["field.name.required"])).toBeTruthy();
  expect(requests).toHaveLength(1);
});

test("rename: a failure keeps the typed name, and Try again sends the same key and If-Match", async () => {
  await openDetail();
  press(words["action.rename"]);
  answers.push(...Array.from({ length: 4 }, () => problem(504, "deadline-exceeded", true)));
  type("b");
  press(words["action.save"]);
  expect(await screen.findByText(catalogue["deadline-exceeded"]!.title)).toBeTruthy();
  expect(nameField().value).toBe("b");
  answers.push(example("b", 2), example("b", 2));
  press(words["action.retry"]);
  await screen.findByRole("heading", { level: 1, name: "b" });
  const patches = requests.filter((r) => r.method === "PATCH");
  expect(patches).toHaveLength(5); // the first try, the policy's three retries, Try again
  expect(new Set(patches.map((r) => r.headers.get("idempotency-key"))).size).toBe(1);
  expect(new Set(patches.map((r) => r.headers.get("if-match")))).toEqual(new Set(['"1"']));
});

test("rename with OpenFGA down (A7): 'Temporarily unavailable' with Try again, the typed name kept, and Try again succeeds", async () => {
  await openDetail();
  press(words["action.rename"]);
  answers.push(...Array.from({ length: 4 }, () => problem(503, "authz-unavailable", true)));
  type("typed while OpenFGA was down");
  press(words["action.save"]);
  expect(await screen.findByText(catalogue["authz-unavailable"]!.body)).toBeTruthy();
  expect(screen.getByText("Temporarily unavailable")).toBeTruthy();
  expect(nameField().value).toBe("typed while OpenFGA was down");
  answers.push(example("typed while OpenFGA was down", 2), example("typed while OpenFGA was down", 2));
  press(words["action.retry"]);
  await screen.findByRole("heading", { level: 1, name: "typed while OpenFGA was down" });
});

test("delete: the confirmation names the example; Delete sends If-Match and a key, then goes to the list", async () => {
  await openDetail();
  press(words["action.delete"]);
  expect(screen.getByRole("dialog", { name: words["delete.heading"] })).toBeTruthy();
  expect(screen.getByText(fill(words["delete.body"], { name: "a" }))).toBeTruthy();
  answers.push(json(200, { id: ID, version: 2 }), json(200, []));
  fireEvent.click(screen.getAllByRole("button", { name: words["action.delete"] }).at(-1)!);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/examples" }));
  expect(requests.map((r) => r.method)).toEqual(["GET", "DELETE"]); // no read of the deleted example
  const del = requests.find((r) => r.method === "DELETE")!;
  expect(del.headers.get("if-match")).toBe('"1"');
  expect(del.headers.get("idempotency-key")).toBeTruthy();
});

test("delete: Cancel sends nothing", async () => {
  await openDetail();
  press(words["action.delete"]);
  press(words["action.cancel"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(requests).toHaveLength(1);
});

test("delete: a failure shows its row, and Try again sends the same key", async () => {
  await openDetail();
  press(words["action.delete"]);
  answers.push(...Array.from({ length: 4 }, () => problem(503, "authz-unavailable", true)));
  fireEvent.click(screen.getAllByRole("button", { name: words["action.delete"] }).at(-1)!);
  expect(await screen.findByText(catalogue["authz-unavailable"]!.title)).toBeTruthy();
  answers.push(json(200, { id: ID, version: 2 }), json(200, []));
  press(words["action.retry"]);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/examples" }));
  expect(new Set(keys("DELETE")).size).toBe(1);
  expect(keys("DELETE")).toHaveLength(5);
});

// OP-444: a live region added together with its text is often not read out, so it is in the dialog first.
test("create: the field error appears in a live region that was there before it (OP-444)", async () => {
  openCreate();
  const error = document.getElementById("example-name-error")!;
  expect(error.getAttribute("aria-live")).toBe("polite");
  // Hidden while empty would take it out of the accessibility tree, the case this avoids (review finding).
  expect(error.className).not.toMatch(/hidden/);
  expect(error.textContent).toBe("");
  submitCreate();
  expect(await screen.findByText(words["field.name.required"])).toBe(error);
});
