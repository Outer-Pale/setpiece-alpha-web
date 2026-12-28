// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { peopleWords as w } from "../src/messages/people-words";
import { personWords as p } from "../src/messages/person-words";
import { transferWords as t } from "../src/messages/transfer-words";
import { fill } from "../src/messages/words";
import { PersonPage } from "../src/organisation/person-page";
import { resetForTests } from "../src/session/sign-in";

// Independent checks of What they own and Transfer (jit, plan 3.12; design/people-admin.md): what the admin is told when it
// can't be known, the focus, and what one opening of the dialog leaves for the next.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => <a href={to} {...rest}>{children}</a>,
}));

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

const LIST = `GET /api/v1/owners/${SAM.id}/examples`;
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
const field = () => dialog().getByLabelText<HTMLInputElement>(t["transfer.search"]);
async function choose(name: string) {
  fireEvent.change(field(), { target: { value: name } });
  fireEvent.click(await dialog().findByRole("button", { name: new RegExp(`^${name}`) }));
}
const always = (reply: Reply) => Array.from({ length: 20 }, () => reply);
const section = () => within(screen.getByRole("region", { name: /own$/, hidden: true }));
/** Nothing is being transferred any more. */
const ended = () => waitFor(() => expect(screen.queryAllByText(t["transfer.busy"])).toHaveLength(0));
/** The service moves item `n` to Bob, but the answer never says so. */
const movedUnsaid = (n: number) => () => {
  const at = items.find((one) => one.id === item(n, "").id)!;
  at.owner = BOB.id;
  at.version += 1;
  return problem(504, "deadline-exceeded");
};

async function open() {
  history.replaceState(null, "", `/organisation/people/${SAM.id}`);
  render(
    <QueryClientProvider client={queryClient}>
      <PersonPage id={SAM.id} />
    </QueryClientProvider>,
  );
  await screen.findByText(p["person.status"]);
}

test("jit back-to-first: after a try with someone else, it never says nothing moved to the first new owner", async () => {
  await open();
  await openTransfer("Annual report", "Budget", "Checklist");
  instead[move(2)] = always(() => problem(409, "not-linked"));
  await choose("Bob");
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.partial.title"], { done: 2, count: 3, new: BOB.name }));
  await choose("Carol");
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.failed.title"], { new: CAROL.name }));
  await choose("Bob");
  press(t["transfer.submit"], dialog());
  await waitFor(() => expect(sent(2)).toHaveLength(3));
  await dialog().findByRole("button", { name: t["transfer.retry"] });
  // T8 is for when nothing has moved to them in this dialog, in any try. Two items had.
  expect(listed(BOB.id)).toHaveLength(2);
  expect(dialog().queryByText(fill(t["transfer.failed.title"], { new: BOB.name }))).toBeNull();
});

test("jit unsure-then-412: a 412 on an item that may have moved isn't told as nothing moved, and it is then sent as before", async () => {
  await open();
  await openTransfer("Annual report");
  await choose("Bob");
  // A 412 can mean that the call before it has just moved the item (org-admin.md, "Transferring an item").
  instead[move(1)] = [movedUnsaid(1), () => problem(412, "precondition-failed")];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.unsure.title"]);
  press(w["ask.retry"], dialog());
  await waitFor(() => expect(sent(1).length).toBeGreaterThan(1));
  await ended();
  expect(dialog().queryByText(fill(t["transfer.failed.title"], { new: BOB.name }))).toBeNull();
  const again = dialog().queryByRole("button", { name: w["ask.retry"] }) ?? dialog().queryByRole("button", { name: t["transfer.retry"] });
  if (again) fireEvent.click(again);
  await dialog().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
  // It isn't on the list any more, so there is no other version to send.
  expect(new Set(sent(1).map(({ key, ifMatch, body }) => JSON.stringify([key, ifMatch, body]))).size).toBe(1);
});

test("jit unsure-then-authz: permissions being down after a lost answer isn't told as nothing moved", async () => {
  await open();
  await openTransfer("Annual report");
  await choose("Bob");
  // authz-unavailable speaks for its own try, or for a change of owner still being applied: never for the try before it.
  instead[move(1)] = [movedUnsaid(1), ...always(() => problem(503, "authz-unavailable", true))];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.unsure.title"]);
  press(w["ask.retry"], dialog());
  await waitFor(() => expect(sent(1).length).toBeGreaterThan(1));
  await ended();
  expect(listed(BOB.id)).toHaveLength(1);
  expect(dialog().queryByText(fill(t["transfer.failed.title"], { new: BOB.name }))).toBeNull();
});

test("jit chosen-then-deactivated: the field never turns the chosen person into an id", async () => {
  await open();
  await openTransfer("Budget");
  await choose("Bob");
  expect(field().value).toBe(BOB.name);
  // Another admin deactivates Bob, and the page reads everyone again.
  people = people.map((one) => (one.id === BOB.id ? { ...one, status: "deactivated" } : one));
  await act(() => queryClient.invalidateQueries({ queryKey: ["members"] }));
  await settle();
  expect([BOB.name, ""]).toContain(field().value);
});

test("jit focus-list-empties: closed while in flight, the focus isn't lost when the last item leaves the list", async () => {
  await open();
  await openTransfer("Annual report", "Budget", "Checklist");
  await choose("Bob");
  items = items.filter(({ name }) => name !== "Checklist"); // deleted meanwhile
  const first = held(() => service(sent(1)[0]!));
  instead[move(1)] = [first.answer];
  press(t["transfer.submit"], dialog());
  await waitFor(() => expect(sent(1)).toHaveLength(1));
  press(t["transfer.close"], dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(section().getByRole("button", { name: t["transfer.open"] })));
  const reads = seen.filter(({ call }) => call === LIST).length;
  const reload = held(() => json(200, { items: listed(SAM.id) }));
  instead[LIST] = [reload.answer];
  first.go();
  await waitFor(() => expect(seen.filter(({ call }) => call === LIST).length).toBeGreaterThan(reads));
  await settle();
  reload.go();
  await section().findByText(t["own.none"]);
  await section().findByText(fill(t["transfer.done.many"], { new: BOB.name, done: 2 }));
  await settle();
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement?.isConnected).toBe(true);
});

test("jit open-question: a question left open can't be answered while a transfer is in flight, and can after it", async () => {
  await open();
  press(p["reactivate.open"]);
  const question = () => within(screen.getByRole("group"));
  await openTransfer("Annual report");
  await choose("Bob");
  const wait = held(() => service(sent(1)[0]!));
  instead[move(1)] = [wait.answer];
  press(t["transfer.submit"], dialog());
  await waitFor(() => expect(sent(1)).toHaveLength(1));
  press(t["transfer.close"], dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const reactivate = `POST /api/v1/people/members/${SAM.id}/reactivate`;
  press(p["reactivate.submit"], question());
  await settle();
  expect(seen.map(({ call }) => call)).not.toContain(reactivate);
  wait.go();
  await section().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
  press(p["reactivate.submit"], question());
  await waitFor(() => expect(seen.filter(({ call }) => call === reactivate)).toHaveLength(1));
});

test("jit clears-change: starting a transfer clears the message, and the Try again, of a change that failed before it", async () => {
  await open();
  instead[`POST /api/v1/people/members/${SAM.id}/reactivate`] = [() => problem(500, "internal")];
  press(p["reactivate.open"]);
  press(p["reactivate.submit"]);
  await screen.findByText(w["change.failed.title"]);
  await openTransfer("Budget");
  await choose("Bob");
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
  expect(screen.queryByText(w["change.failed.title"])).toBeNull();
  expect(screen.queryByRole("button", { name: w["ask.retry"], hidden: true })).toBeNull();
});

test("jit opened-again: after a partial failure is closed, the next opening starts clean, for what is ticked now", async () => {
  await open();
  await openTransfer("Annual report", "Budget");
  await choose("Bob");
  instead[move(2)] = [() => problem(409, "not-linked")];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.left"]);
  press(t["transfer.close"], dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(section().queryByText("Annual report")).toBeNull());
  await openTransfer("Budget", "Checklist");
  expect(dialog().getByRole("heading", { name: fill(t["transfer.heading.many"], { person: SAM.name, count: 2 }) })).toBeTruthy();
  expect(field().value).toBe("");
  expect(dialog().queryByText(t["transfer.left"])).toBeNull();
  expect(dialog().queryByRole("button", { name: t["transfer.retry"] })).toBeNull();
  await choose("Carol");
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.many"], { new: CAROL.name, done: 2 }));
  expect(sent(1)).toHaveLength(1);
  expect(sent(2).map(({ body }) => body!.to)).toEqual([BOB.id, CAROL.id]);
  expect(new Set(sent(2).map(({ key }) => key)).size).toBe(2);
});

test("jit opened-in-flight: opened again while in flight it is still the same transfer, and its end takes the focus", async () => {
  await open();
  await openTransfer("Annual report", "Budget");
  await choose("Bob");
  const wait = held(() => service(sent(1)[0]!));
  instead[move(1)] = [wait.answer];
  press(t["transfer.submit"], dialog());
  await waitFor(() => expect(sent(1)).toHaveLength(1));
  press(t["transfer.close"], dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await openTransfer("Checklist");
  expect(dialog().getByRole("heading", { name: fill(t["transfer.heading.many"], { person: SAM.name, count: 2 }) })).toBeTruthy();
  press(t["transfer.busy"], dialog());
  wait.go();
  const done = await dialog().findByText(fill(t["transfer.done.many"], { new: BOB.name, done: 2 }));
  await settle();
  expect(document.activeElement!.contains(done)).toBe(true);
  expect(document.activeElement).not.toBe(document.body);
  expect([1, 2, 3].map((n) => sent(n).length)).toEqual([1, 1, 0]);
});

test("jit list-fails-behind: the list failing to load again behind the open dialog changes nothing about what is sent", async () => {
  await open();
  await openTransfer("Annual report", "Checklist");
  await choose("Bob");
  instead[LIST] = always(() => problem(503, "unavailable", true));
  await act(() => queryClient.invalidateQueries({ queryKey: ["owned"] }));
  await section().findByText(t["own.failed.title"]);
  expect(field().value).toBe(BOB.name);
  instead = {};
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.many"], { new: BOB.name, done: 2 }));
  expect([1, 2, 3].map((n) => sent(n).length)).toEqual([1, 0, 1]);
});

test("jit long-list: a list of more pages than other lists read is shown whole", async () => {
  items = Array.from({ length: 12 }, (_, i) => item(i + 1, `Item ${String(i + 1).padStart(2, "0")}`));
  instead[LIST] = listed(SAM.id).map((one, i) => () => json(200, { items: [one], ...(i < 11 && { nextPageToken: `page-${i + 2}` }) }));
  await open();
  await section().findByText("Item 01");
  expect(section().getAllByRole("listitem")).toHaveLength(12);
  expect(section().getByText("Item 12")).toBeTruthy();
});

test("jit same-name: a new owner who shares a name with someone deactivated is told apart in the field and the result", async () => {
  people = [...people, person(5, BOB.name, { email: "other@example.test", status: "deactivated" })];
  const label = `${BOB.name} (${BOB.email})`;
  await open();
  await openTransfer("Budget");
  await choose("Bob");
  expect(field().value).toBe(label);
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.one"], { new: label }));
  expect(sent(2)[0]!.body!.to).toBe(BOB.id);
});
