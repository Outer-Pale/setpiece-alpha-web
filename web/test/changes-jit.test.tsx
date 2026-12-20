// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Etag } from "../src/api/etag";
import { exampleKeys, useCreateExample, useDeleteExample } from "../src/api/hooks";
import { createQueryClient } from "../src/api/retry";
import { CreateDialog } from "../src/examples/create-dialog";
import { ExamplePage } from "../src/examples/example-page";
import { catalogue } from "../src/messages/catalogue";
import { fill, words } from "../src/messages/words";

// Independent tests of create, rename and delete (OP-437) through the real API
// layer and retry policy with a fake fetch, aimed at what the change's own
// tests did not cover.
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
const created = (name: string) => json(201, { id: ID, name, version: 1 }, { etag: '"1"' });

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

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
const show = (ui: ReactNode) => render(ui, { wrapper });
const nameField = () => screen.getByLabelText(words["field.name"]) as HTMLInputElement;
const type = (value: string) => fireEvent.change(nameField(), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const sent = (method: string) => requests.filter((r) => r.method === method);
const keys = (method: string) => sent(method).map((r) => r.headers.get("idempotency-key"));

function openCreate() {
  show(<CreateDialog />);
  press(words["action.create"]);
}
const submitCreate = () => fireEvent.click(screen.getAllByRole("button", { name: words["action.create"] }).at(-1)!);
const confirmDelete = () => fireEvent.click(screen.getAllByRole("button", { name: words["action.delete"] }).at(-1)!);

async function openDetail() {
  answers.push(example("a", 1));
  show(<ExamplePage id={ID} />);
  await screen.findByRole("heading", { level: 1, name: "a" });
}

test("hook: after a success, mutate with the same input is a new action with a new key", async () => {
  const { result } = renderHook(() => useCreateExample(), { wrapper });
  answers.push(created("a"), json(200, []));
  act(() => result.current.mutate({ name: "a" }));
  await waitFor(() => expect(result.current.status).toBe("success"));
  answers.push(created("a"), json(200, []));
  act(() => result.current.mutate({ name: "a" }));
  await waitFor(() => expect(keys("POST")).toHaveLength(2));
  const [first, second] = keys("POST");
  expect(second).toBeTruthy();
  expect(second).not.toBe(first);
});

test("rename: a background refetch while the dialog is open does not change the If-Match sent", async () => {
  await openDetail();
  press(words["action.rename"]);
  answers.push(example("a", 2));
  await act(() => queryClient.refetchQueries({ queryKey: exampleKeys.detail(ID) }));
  await screen.findByText(fill(words["example.version"], { version: 2 }));
  expect(screen.getByRole("dialog", { name: words["rename.heading"] })).toBeTruthy();
  answers.push(example("b", 3), example("b", 3));
  type("b");
  press(words["action.save"]);
  await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
  expect(sent("PATCH")[0]!.headers.get("if-match")).toBe('"1"');
});

test("rename: after a successful rename, renaming again sends the new ETag and a new key", async () => {
  await openDetail();
  press(words["action.rename"]);
  answers.push(example("b", 2), example("b", 2));
  type("b");
  press(words["action.save"]);
  await screen.findByRole("heading", { level: 1, name: "b" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  press(words["action.rename"]);
  expect(nameField().value).toBe("b");
  answers.push(example("c", 3), example("c", 3));
  type("c");
  press(words["action.save"]);
  await screen.findByRole("heading", { level: 1, name: "c" });
  const patches = sent("PATCH");
  expect(patches).toHaveLength(2);
  expect(patches[1]!.headers.get("if-match")).toBe('"2"');
  expect(patches[1]!.headers.get("idempotency-key")).not.toBe(patches[0]!.headers.get("idempotency-key"));
});

test("delete: a double-click on Delete sends one DELETE", async () => {
  // Called twice before any render, so the busy button cannot hide a missing
  // guard (the page re-renders when a change is sent, OP-440).
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useDeleteExample(), { wrapper });
  answers.push(json(200, { id: ID, version: 2 }), json(200, []));
  const input = { id: ID, etag: '"1"' as Etag };
  act(() => {
    result.current.mutate(input);
    result.current.mutate(input);
  });
  await waitFor(() => expect(result.current.status).toBe("success"));
  expect(sent("DELETE")).toHaveLength(1);
});

test("create: after the server's field error on /name, a corrected name is sent with a new key", async () => {
  answers.push(problem(400, "validation-failed", false, { errors: [{ pointer: "/name", detail: "bad" }] }));
  openCreate();
  type("a");
  submitCreate();
  expect(await screen.findByText(catalogue["validation-failed"]!.body)).toBeTruthy();
  answers.push(created("b"), json(200, []));
  type("b");
  submitCreate();
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/examples/$id", params: { id: ID } }));
  const posts = sent("POST");
  expect(posts).toHaveLength(2);
  expect(await posts[1]!.json()).toEqual({ name: "b" });
  expect(posts[1]!.headers.get("idempotency-key")).not.toBe(posts[0]!.headers.get("idempotency-key"));
});

test("create: a validation-failed on another field is not swallowed: its catalogue row shows", async () => {
  answers.push(problem(400, "validation-failed", false, { errors: [{ pointer: "/other", detail: "bad" }] }));
  openCreate();
  type("a");
  submitCreate();
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(catalogue["validation-failed"]!.title);
  expect(nameField().getAttribute("aria-invalid")).toBeNull();
  expect(nameField().value).toBe("a");
});

test("create: 200 characters outside the BMP are within the contract's maxLength and are sent", async () => {
  // JSON Schema maxLength counts code points, not UTF-16 units.
  const name = "\u{1F600}".repeat(200);
  answers.push(created(name), json(200, []));
  openCreate();
  type(name);
  submitCreate();
  await waitFor(() => expect(sent("POST")).toHaveLength(1));
  expect(await sent("POST")[0]!.json()).toEqual({ name });
});
