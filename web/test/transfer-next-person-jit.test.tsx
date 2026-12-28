// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { personWords as p } from "../src/messages/person-words";
import { transferWords as t } from "../src/messages/transfer-words";
import { fill } from "../src/messages/words";
import { router } from "../src/router";
import { resetForTests } from "../src/session/sign-in";

// Independent test for plan 3.12 (jit): the real routes, from one person to the next while the first one's items are being
// transferred. The shell is a stand-in.
vi.mock("../src/shell/shell-layout", async () => {
  const { Outlet } = await import("@tanstack/react-router");
  return { ShellLayout: () => <Outlet /> };
});

const person = (n: number, name: string, more: object = {}) => ({
  id: `0a5c1f2e-1111-4a11-8a11-00000000000${n}`,
  name,
  email: `${name.split(" ")[0]!.toLowerCase()}@example.test`,
  status: "active",
  admin: false,
  ...more,
});
const ALICE = person(1, "Alice Example", { admin: true });
const SAM = person(2, "Sam Leaver", { status: "deactivated" });
const BOB = person(3, "Bob Example");
const CAROL = person(4, "Carol Example");

type Item = { id: string; type: "example"; name: string; version: number; owner: string };
const item = (n: number, name: string): Item => ({
  id: `1b4e28ba-2fa1-41d2-883f-0000000000${String(n).padStart(2, "0")}`,
  type: "example",
  name,
  version: n,
  owner: SAM.id,
});
type Seen = { call: string; key: string | null; ifMatch: string | null; body: { from: string; to: string } | undefined };
type Reply = () => Response | Promise<Response>;
let people: ReturnType<typeof person>[];
let items: Item[];
let seen: Seen[];
/** Answers that go before the service's own, by call. */
let instead: Record<string, Reply[]>;
let queryClient: QueryClient;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string, retryable = false) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const listed = (owner: string) => items.filter((one) => one.owner === owner).map(({ id, type, name, version }) => ({ id, type, name, version }));

/** The routes as docs/designs/org-admin.md in set-piece-project describes them. */
function service({ call, ifMatch, body }: Seen): Response {
  const [method, path] = call.split(" ") as [string, string];
  if (path === "/auth/me") return json(200, { personId: ALICE.id, name: ALICE.name, email: ALICE.email, organisation: "Development" });
  if (path === "/api/v1/people/me") return json(200, { admin: true });
  if (path === "/api/v1/people/invites") return json(200, { items: [] });
  if (path === "/api/v1/people/members") return json(200, { items: people });
  const [, what, id] = /^\/api\/v1\/(people\/members|owners|examples)\/([^/]+)/.exec(path)!;
  if (what === "owners") return json(200, { items: listed(id!) });
  if (what === "people/members") return method === "POST" ? json(200, { id }) : json(200, people.find((one) => one.id === id));
  const at = items.find((one) => one.id === id);
  if (body!.to === ALICE.id) return problem(400, "new-owner-is-you");
  if (!at) return problem(404, "not-found");
  if (at.owner === body!.to) return json(200, { id, version: at.version });
  if (at.owner !== body!.from) return problem(409, "not-the-owner");
  if (people.find((one) => one.id === body!.to)?.status !== "active") return problem(400, "new-owner-not-active");
  if (ifMatch !== `"${at.version}"`) return problem(412, "precondition-failed");
  at.owner = body!.to;
  at.version += 1;
  return json(200, { id, version: at.version });
}

beforeEach(() => {
  resetForTests();
  document.head.innerHTML = "";
  people = [ALICE, SAM, BOB, CAROL].map((one) => ({ ...one }));
  items = [item(1, "Annual report"), item(2, "Budget"), item(3, "Checklist")];
  seen = [];
  instead = {};
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    const text = await request.text();
    const one: Seen = {
      call: `${request.method} ${new URL(request.url).pathname}`,
      key: request.headers.get("idempotency-key"),
      ifMatch: request.headers.get("if-match"),
      body: text ? (JSON.parse(text) as Seen["body"]) : undefined,
    };
    seen.push(one);
    return (instead[one.call]?.shift() ?? (() => service(one)))();
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

const move = (n: number) => `POST /api/v1/examples/${item(n, "").id}/transfer`;
const sent = (n: number) => seen.filter(({ call }) => call === move(n));
/** An answer that waits: `go` lets the service decide it. */
function held(make: () => Response) {
  let go = () => {};
  const promise = new Promise<Response>((resolve) => (go = () => resolve(make())));
  return { answer: () => promise, go: () => go() };
}
/** Lets everything already answered show. */
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));

const dialog = () => within(screen.getByRole("dialog"));
const press = (name: string, where: { getByRole: typeof screen.getByRole } = screen) => fireEvent.click(where.getByRole("button", { name }));
async function openTransfer(...names: string[]) {
  for (const name of names) {
    const box = await screen.findByRole<HTMLInputElement>("checkbox", { name: new RegExp(`^${name}`) });
    if (!box.checked) fireEvent.click(box);
  }
  press(t["transfer.open"]);
  await screen.findByRole("dialog");
}

test("jit transfer-next-person: a transfer goes on when the admin moves to the new owner's page, which says nothing of it and then lists the items", async () => {
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: [`/organisation/people/${SAM.id}`] }) });
  await act(async () => void (await router.load()));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: SAM.name });
  await openTransfer("Annual report", "Budget");
  fireEvent.change(dialog().getByLabelText(t["transfer.search"]), { target: { value: "bob" } });
  fireEvent.click(await dialog().findByRole("button", { name: /^Bob/ }));
  const wait = held(() => service(sent(1)[0]!));
  instead[move(1)] = [wait.answer];
  press(t["transfer.submit"], dialog());
  await waitFor(() => expect(sent(1)).toHaveLength(1));

  await act(async () => void (await router.navigate({ to: "/organisation/people/$id", params: { id: BOB.id } })));
  await screen.findByRole("heading", { level: 1, name: BOB.name });
  await screen.findByText(t["own.none"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(t["transfer.busy"])).toBeNull();

  wait.go();
  await screen.findByText("Annual report");
  await screen.findByText("Budget");
  await settle();
  expect(sent(2)).toHaveLength(1);
  expect(sent(2)[0]!.body).toEqual({ from: SAM.id, to: BOB.id });
  expect(screen.queryByText(fill(t["transfer.done.many"], { new: BOB.name, done: 2 }))).toBeNull();
  expect(screen.getAllByRole<HTMLInputElement>("checkbox").some((one) => one.checked)).toBe(false);
  // Nothing of Sam's transfer holds Bob's changes back.
  press(p["deactivate.open"]);
  expect(screen.getByRole("group")).toBeTruthy();
});
