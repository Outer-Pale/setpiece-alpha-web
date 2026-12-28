// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { peopleWords as w } from "../src/messages/people-words";
import { personWords as p } from "../src/messages/person-words";
import { shareWords as s } from "../src/messages/share-words";
import { transferWords as t } from "../src/messages/transfer-words";
import { fill, words } from "../src/messages/words";
import { PersonPage } from "../src/organisation/person-page";
import { navigation, onApiError, resetForTests } from "../src/session/sign-in";

// What they own and Transfer (plan 3.12), through the real API layer and a small `people` and `sample` behind a fake fetch.
// The ids in the test names are the states of design/people-admin.md.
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
const GONE = person(5, "Gone Example", { status: "deactivated" });

type Item = { id: string; type: "example"; name: string; version: number; owner: string };
const item = (n: number, name: string, owner = SAM.id): Item => ({ id: `1b4e28ba-2fa1-41d2-883f-00000000000${n}`, type: "example", name, version: n, owner });

type Reply = () => Response | Error | Promise<Response>;
type Seen = { call: string; key: string | null; ifMatch: string | null; body: { from: string; to: string } | undefined };
let people: ReturnType<typeof person>[];
let items: Item[];
let seen: Seen[];
let instead: Record<string, Reply[]>;
let queryClient: QueryClient;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string, retryable = false) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const listed = (owner: string) => items.filter((one) => one.owner === owner).map(({ id, type, name, version }) => ({ id, type, name, version }));

function service({ call, ifMatch, body }: Seen): Response {
  const [method, path] = call.split(" ") as [string, string];
  if (path === "/auth/me") return json(200, { personId: ALICE.id, name: ALICE.name, email: ALICE.email, organisation: "Development" });
  if (path === "/api/v1/people/members") return json(200, { items: people });
  const [, what, id, change] = /^\/api\/v1\/(people\/members|owners|examples)\/([^/]+)\/?(.*)$/.exec(path)!;
  if (what === "owners") return json(200, { items: listed(id!) });
  if (what === "people/members") return method === "POST" ? json(200, { id }) : json(200, people.find((one) => one.id === id));
  expect(change).toBe("transfer");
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
  navigation.assign = vi.fn();
  people = [ALICE, SAM, BOB, CAROL, GONE];
  items = [item(1, "Annual report"), item(2, "Budget"), item(3, "Checklist"), item(9, "Bob's own", BOB.id)];
  seen = [];
  instead = {};
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    const text = await request.text();
    const one: Seen = {
      call: `${request.method} ${new URL(request.url).pathname}`,
      key: request.headers.get("idempotency-key"),
      ifMatch: request.headers.get("if-match"),
      body: text ? JSON.parse(text) : undefined,
    };
    seen.push(one);
    const next = await (instead[one.call]?.shift() ?? (() => service(one)))();
    if (next instanceof Error) throw next;
    return next;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LIST = `GET /api/v1/owners/${SAM.id}/examples`;
const MEMBERS = "GET /api/v1/people/members";
const move = (n: number) => `POST /api/v1/examples/${item(n, "").id}/transfer`;
const sent = (n: number) => seen.filter(({ call }) => call === move(n));
const always = (reply: Reply) => Array.from({ length: 20 }, () => reply);
function held(make: () => Response) {
  let go = () => {};
  const promise = new Promise<Response>((resolve) => (go = () => resolve(make())));
  return { answer: () => promise, go: () => go() };
}
/** The service moves it, and the answer is lost. */
const lost = (n: number, answer: () => Response | Error) => () => {
  const at = items.find((one) => one.id === item(n, "").id)!;
  at.owner = BOB.id;
  at.version += 1;
  return answer();
};

async function open(id = SAM.id) {
  history.replaceState(null, "", `/organisation/people/${id}`);
  queryClient = createQueryClient({ retryDelay: () => 0, onError: onApiError });
  render(
    <QueryClientProvider client={queryClient}>
      <PersonPage id={id} />
    </QueryClientProvider>,
  );
  await screen.findByText(p["person.status"]);
}
const section = () => within(screen.getByRole("region", { name: /own$/, hidden: true }));
const dialog = () => within(screen.getByRole("dialog"));
const press = (name: string, within_: { getByRole: typeof screen.getByRole } = screen) => fireEvent.click(within_.getByRole("button", { name }));
async function openTransfer(...names: string[]) {
  for (const name of names) fireEvent.click(await screen.findByRole("checkbox", { name: new RegExp(`^${name}`) }));
  press(t["transfer.open"]);
  await screen.findByRole("dialog");
}
const type = (text: string) => fireEvent.change(dialog().getByLabelText(t["transfer.search"]), { target: { value: text } });
async function choose(name: string) {
  type(name);
  fireEvent.click(await dialog().findByRole("button", { name: new RegExp(`^${name}`) }));
}
const all = ["Annual report", "Budget", "Checklist"];
const names = () => dialog().queryAllByRole("listitem").map((one) => one.textContent);
const bob = { new: BOB.name, person: SAM.name };

test("W1, W2: loading, then every item by name with nothing ticked, and no way to open one", async () => {
  const wait = held(() => json(200, { items: listed(SAM.id).reverse() }));
  instead[LIST] = [wait.answer];
  await open();
  expect(section().getByText(t["own.loading"])).toBeTruthy();
  expect(screen.getByRole("button", { name: p["reactivate.open"] })).toBeTruthy();
  wait.go();
  await section().findByText(t["own.note"]);
  expect(section().getAllByRole("listitem").map((one) => one.textContent)).toEqual(all.map((name) => name + t["own.type.example"]));
  expect(section().getAllByRole<HTMLInputElement>("checkbox").some((one) => one.checked)).toBe(false);
  expect(section().queryByRole("link")).toBeNull();
});

test("W2: every page is read, an empty one too, and an item that comes twice counts once with its later version", async () => {
  const [one, two, three] = listed(SAM.id) as [Item, Item, Item];
  instead[LIST] = [
    () => json(200, { items: [one, two], nextPageToken: "a" }),
    () => json(200, { items: [], nextPageToken: "b" }),
    () => json(200, { items: [three, { ...one, version: 7 }] }),
  ];
  await open();
  await section().findByText("Checklist");
  expect(section().getAllByRole("listitem")).toHaveLength(3);
  await openTransfer("Annual report");
  await choose("Bob");
  press(t["transfer.submit"], dialog());
  await waitFor(() => expect(sent(1)[0]?.ifMatch).toBe('"7"'));
});

test("W3: someone who owns nothing", async () => {
  items = [];
  await open();
  await section().findByText(t["own.none"]);
  expect(section().queryByRole("button")).toBeNull();
});

test("W4: a page of the list that fails never reads as nothing, leaves the rest of the page, and can be tried again", async () => {
  instead[LIST] = [() => json(200, { items: listed(SAM.id), nextPageToken: "a" }), ...Array.from({ length: 4 }, () => () => problem(503, "unavailable", true))];
  // The retries read the first page again.
  await open();
  instead[LIST] = always(() => problem(503, "unavailable", true));
  await section().findByText(t["own.failed.title"]);
  expect(section().queryByText(t["own.none"])).toBeNull();
  expect(section().queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("button", { name: p["reactivate.open"] })).toBeTruthy();
  instead = {};
  press(w["ask.retry"], section());
  await section().findByText("Budget");
  expect(document.activeElement!.textContent).toBe(t["own.heading"]);
});

test("W5: Transfer with nothing ticked says so and opens nothing; Select all ticks and unticks everything", async () => {
  await open();
  await section().findByText("Budget");
  press(t["transfer.open"]);
  expect(section().getByText(t["own.choose"])).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  const every = section().getByRole("checkbox", { name: t["own.all"] });
  fireEvent.click(every);
  expect(section().queryByText(t["own.choose"])).toBeNull();
  expect(section().getAllByRole<HTMLInputElement>("checkbox").every((one) => one.checked)).toBe(true);
  fireEvent.click(every);
  expect(section().getAllByRole<HTMLInputElement>("checkbox").some((one) => one.checked)).toBe(false);
});

test("the admin's own page speaks to them, and what they own can go to a colleague", async () => {
  items = [item(1, "Annual report", ALICE.id)];
  await open(ALICE.id);
  await section().findByText(t["own.note.self"]);
  expect(section().getByRole("heading", { name: t["own.heading.self"] })).toBeTruthy();
  await openTransfer("Annual report");
  await choose("Bob");
  expect(dialog().getByText(fill(t["transfer.body.self"], { new: BOB.name }))).toBeTruthy();
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
  await screen.findByText(t["own.none.self"]);
});

test("T1, T2, N9: the owner and the admin can't be chosen, a deactivated colleague isn't found, and someone must be", async () => {
  people = [ALICE, { ...SAM, status: "active" }, BOB, GONE];
  await open();
  await openTransfer("Budget");
  expect(dialog().getByRole("heading", { name: fill(t["transfer.heading.one"], { person: SAM.name }) })).toBeTruthy();
  press(t["transfer.submit"], dialog());
  expect(dialog().getByText(s["share.choose"])).toBeTruthy();
  type("example");
  expect(names()).toEqual([ALICE.name + ALICE.email + t["transfer.results.you"], BOB.name + BOB.email]);
  expect(dialog().queryByRole("button", { name: /^Alice/ })).toBeNull();
  type("sam");
  expect(dialog().getByText(t["transfer.results.owner"])).toBeTruthy();
  expect(dialog().queryByRole("button", { name: /^Sam/ })).toBeNull();
  expect(seen.filter(({ call }) => call.startsWith("POST"))).toHaveLength(0);
});

test("T3: names that can't be loaded are said, and Try again brings them", async () => {
  instead[MEMBERS] = Array.from({ length: 4 }, () => () => problem(503, "unavailable", true));
  await open();
  await openTransfer("Budget");
  await dialog().findByText(s["share.names-failed.title"]);
  expect(dialog().getByText(t["transfer.names-failed.body"])).toBeTruthy();
  press(w["ask.retry"], dialog());
  await waitFor(() => expect(dialog().queryByText(s["share.names-failed.title"])).toBeNull());
  await choose("Bob");
  expect(dialog().getByText(fill(t["transfer.body"], bob))).toBeTruthy();
});

test("T4 to T6: a leaver's three items move in one action, one request each with its own key and the listed version", async () => {
  await open();
  await openTransfer(...all);
  expect(dialog().getByRole("heading", { name: fill(t["transfer.heading.many"], { person: SAM.name, count: 3 }) })).toBeTruthy();
  await choose("Bob");
  expect(dialog().getByText(fill(t["transfer.body"], bob))).toBeTruthy();
  const wait = held(() => service(sent(1)[0]!));
  instead[move(1)] = [wait.answer];
  press(t["transfer.submit"], dialog());
  const busy = await dialog().findByRole("button", { name: t["transfer.busy"] });
  fireEvent.click(busy);
  wait.go();
  await dialog().findByText(fill(t["transfer.done.many"], { new: BOB.name, done: 3 }));
  expect(dialog().getByText(t["transfer.tell"])).toBeTruthy();
  expect(document.activeElement!.textContent).toContain(t["transfer.tell"]);
  const calls = [1, 2, 3].flatMap(sent);
  expect(calls).toHaveLength(3);
  expect(calls.map(({ ifMatch }) => ifMatch)).toEqual(['"1"', '"2"', '"3"']);
  expect(new Set(calls.map(({ key }) => key)).size).toBe(3);
  expect(calls.every(({ body }) => body!.from === SAM.id && body!.to === BOB.id)).toBe(true);
  press(t["transfer.close"], dialog());
  expect(section().getByText(t["own.none"])).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await act(() => new Promise((resolve) => setTimeout(resolve)));
  expect(document.activeElement!.textContent).toBe(t["own.heading"]);
});

test("T7: a partial failure names what is left, and only that is sent again, with the same key", async () => {
  await open();
  await openTransfer(...all);
  await choose("Bob");
  instead[move(2)] = always(() => problem(503, "authz-unavailable", true));
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.partial.title"], { done: 2, count: 3, new: BOB.name }));
  expect(dialog().getByText(t["transfer.left"])).toBeTruthy();
  expect(dialog().getByText(fill(t["transfer.left.note"], { person: SAM.name }))).toBeTruthy();
  expect(names()).toEqual(["Budget"]);
  expect(dialog().getByLabelText<HTMLInputElement>(t["transfer.search"]).value).toBe(BOB.name);
  expect(dialog().queryByRole("button", { name: t["transfer.submit"] })).toBeNull();
  instead = {};
  press(t["transfer.retry"], dialog());
  await dialog().findByText(fill(t["transfer.done.many"], { new: BOB.name, done: 3 }));
  expect([sent(1).length, sent(3).length]).toEqual([1, 1]);
  expect(new Set(sent(2).map(({ key }) => key)).size).toBe(1);
});

test("T7: what is left can go to someone else, who starts the counts again", async () => {
  await open();
  await openTransfer(...all);
  await choose("Bob");
  instead[move(2)] = always(() => problem(409, "not-linked"));
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.left"]);
  instead = {};
  await choose("Carol");
  expect(dialog().queryByText(t["transfer.left"])).toBeNull();
  expect(dialog().getByRole("heading", { name: fill(t["transfer.heading.one"], { person: SAM.name }) })).toBeTruthy();
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.one"], { new: CAROL.name }));
  expect(sent(1)).toHaveLength(1);
  expect(sent(2).map(({ body }) => body!.to)).toEqual([BOB.id, CAROL.id]);
  expect(new Set(sent(2).map(({ key }) => key)).size).toBe(2);
});

test("T8: nothing moved, with the contact; an item that changed meanwhile goes with its present version and a new key", async () => {
  document.head.innerHTML = '<meta name="support-contact" content="Pat">';
  await open();
  await openTransfer("Budget");
  items[1]!.version = 40;
  await choose("Bob");
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.failed.title"], { new: BOB.name }));
  expect(names()).toEqual(["Budget"]);
  expect(dialog().getByText(fill(words["contact.help"], { contact: "Pat" }))).toBeTruthy();
  expect(sent(2)).toHaveLength(1);
  press(t["transfer.retry"], dialog());
  await dialog().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
  expect(sent(2).map(({ ifMatch }) => ifMatch)).toEqual(['"2"', '"40"']);
  expect(new Set(sent(2).map(({ key }) => key)).size).toBe(2);
});

test("T9: items deleted or moved by someone else are named, and aren't counted as moved", async () => {
  await open();
  await openTransfer(...all);
  items = items.filter(({ name }) => name !== "Budget");
  items.find(({ name }) => name === "Checklist")!.owner = CAROL.id;
  await choose("Bob");
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
  expect(dialog().getByText(t["transfer.gone"])).toBeTruthy();
  expect(names()).toEqual(["Budget", "Checklist"]);
  expect(dialog().queryByRole("button", { name: t["transfer.retry"] })).toBeNull();
});

test("T9: when nothing moved and nothing is left, it says so and offers only Close", async () => {
  await open();
  await openTransfer("Budget");
  items = [];
  await choose("Bob");
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.failed.title"], { new: BOB.name }));
  expect(names()).toEqual(["Budget"]);
  expect(dialog().getAllByRole("button").map((one) => one.textContent)).toEqual([t["transfer.close"]]);
});

test.each([
  ["a lost connection", () => new TypeError("failed")],
  ["a timeout", () => problem(504, "deadline-exceeded")],
  ["the helper losing its connection", () => problem(503, "unavailable", true)],
  ["one still running", () => problem(409, "idempotency-in-progress", true)],
])("T10: after %s it can't tell, and Try again sends exactly the same request, for that item alone", async (_what, answer) => {
  await open();
  await openTransfer(...all);
  await choose("Bob");
  instead[move(1)] = [lost(1, answer), ...Array.from({ length: 3 }, () => answer)];
  instead[move(3)] = [() => problem(409, "not-linked")];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.unsure.title"]);
  expect(names()).toEqual(["Annual report"]);
  // The new owner can't change until this is settled.
  expect(dialog().queryByLabelText(t["transfer.search"])).toBeNull();
  instead = {};
  press(w["ask.retry"], dialog());
  await dialog().findByText(fill(t["transfer.partial.title"], { done: 2, count: 3, new: BOB.name }));
  expect(names()).toEqual(["Checklist"]);
  expect(new Set(sent(1).map(({ key, ifMatch, body }) => JSON.stringify([key, ifMatch, body]))).size).toBe(1);
  expect([sent(2).length, sent(3).length]).toEqual([1, 1]);
});

test("T10: a try that says nothing about the one before it, such as too many requests, settles nothing", async () => {
  await open();
  await openTransfer("Budget");
  await choose("Bob");
  instead[move(2)] = [lost(2, () => new TypeError("failed")), () => json(429, { message: "API rate limit exceeded" })];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.unsure.title"]);
  press(w["ask.retry"], dialog());
  await dialog().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
});

test("T10: an item with no answer that then turns out to have changed goes with its present version", async () => {
  await open();
  await openTransfer("Budget");
  await choose("Bob");
  instead[move(2)] = [() => problem(504, "deadline-exceeded")];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.unsure.title"]);
  items[1]!.version = 40;
  press(w["ask.retry"], dialog());
  await waitFor(() => expect(sent(2)).toHaveLength(2));
  fireEvent.click(await dialog().findByRole("button", { name: w["ask.retry"] }));
  await dialog().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
  expect(sent(2).map(({ ifMatch }) => ifMatch)).toEqual(['"2"', '"2"', '"40"']);
});

test("a platform that is down is retried three times in all, and after two items with no answer the rest isn't sent", async () => {
  await open();
  await openTransfer(...all);
  await choose("Bob");
  for (const n of [1, 2, 3]) instead[move(n)] = always(() => new TypeError("failed"));
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.unsure.title"]);
  expect(names()).toEqual(all.slice(0, 2));
  expect([1, 2, 3].map((n) => sent(n).length)).toEqual([4, 1, 0]);
  instead = {};
  press(w["ask.retry"], dialog());
  await dialog().findByText(t["transfer.left"]);
  expect(names()).toEqual(["Checklist"]);
});

test("T11: a new owner without an active account is refused once, the choice is cleared, and what had moved is said", async () => {
  await open();
  await openTransfer(...all);
  await choose("Bob");
  instead[move(2)] = [() => problem(400, "new-owner-not-active")];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.refused.title"], { new: BOB.name }));
  expect(dialog().getByText(fill(t["transfer.partial.title"], { done: 1, count: 3, new: BOB.name }))).toBeTruthy();
  expect(names()).toEqual(["Budget", "Checklist"]);
  expect(sent(3)).toHaveLength(0);
  expect(dialog().getByLabelText<HTMLInputElement>(t["transfer.search"]).value).toBe("");
  expect(dialog().queryByRole("button", { name: t["transfer.retry"] })).toBeNull();
  await choose("Carol");
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.many"], { new: CAROL.name, done: 2 }));
});

test("T11, T12: with nothing moved, only the refusal shows", async () => {
  await open();
  await openTransfer(...all);
  await choose("Bob");
  instead[move(1)] = [() => problem(400, "new-owner-is-you")];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.self.title"]);
  expect(dialog().getByText(t["transfer.self.body"])).toBeTruthy();
  expect(dialog().queryByText(t["transfer.left"])).toBeNull();
  expect(dialog().queryByText(fill(t["transfer.failed.title"], { new: BOB.name }))).toBeNull();
});

test("T10 then T11: an item with no answer is settled before the refusal shows", async () => {
  await open();
  await openTransfer("Annual report", "Budget");
  await choose("Bob");
  instead[move(1)] = [lost(1, () => problem(504, "deadline-exceeded"))];
  instead[move(2)] = [() => problem(400, "new-owner-not-active")];
  press(t["transfer.submit"], dialog());
  await dialog().findByText(t["transfer.unsure.title"]);
  expect(dialog().queryByText(t["transfer.refused.body"])).toBeNull();
  press(w["ask.retry"], dialog());
  await dialog().findByText(t["transfer.refused.body"]);
  expect(dialog().getByText(fill(t["transfer.partial.title"], { done: 1, count: 2, new: BOB.name }))).toBeTruthy();
});

test("T5: closing the dialog doesn't stop it: the page's other changes wait, and the section says what is left", async () => {
  await open();
  await openTransfer("Annual report", "Budget");
  await choose("Bob");
  const wait = held(() => service(sent(1)[0]!));
  instead[move(1)] = [wait.answer];
  instead[move(2)] = [() => problem(409, "not-linked")];
  press(t["transfer.submit"], dialog());
  await waitFor(() => expect(sent(1)).toHaveLength(1));
  press(t["transfer.close"], dialog());
  expect(section().getByText(t["transfer.busy"])).toBeTruthy();
  press(p["reactivate.open"]);
  expect(screen.queryByRole("group")).toBeNull();
  wait.go();
  await section().findByText(fill(t["transfer.partial.title"], { done: 1, count: 2, new: BOB.name }));
  press(t["transfer.retry"], section());
  await section().findByText(fill(t["transfer.done.many"], { new: BOB.name, done: 2 }));
  // The next change clears the message.
  press(p["reactivate.open"]);
  press(p["reactivate.submit"]);
  await screen.findByText(fill(p["reactivate.done"], { person: SAM.name }));
  expect(section().queryByText(t["transfer.tell"])).toBeNull();
});

test("a change to the person in flight turns Transfer off", async () => {
  await open();
  fireEvent.click(await screen.findByRole("checkbox", { name: /^Budget/ }));
  const wait = held(() => json(200, { id: SAM.id }));
  instead[`POST /api/v1/people/members/${SAM.id}/reactivate`] = [wait.answer];
  press(p["reactivate.open"]);
  press(p["reactivate.submit"]);
  await screen.findByRole("button", { name: w["ask.busy"] });
  press(t["transfer.open"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  wait.go();
  await screen.findByText(fill(p["reactivate.done"], { person: SAM.name }));
  press(t["transfer.open"]);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("a person who can't be read again doesn't take an open transfer away", async () => {
  await open();
  await openTransfer("Budget");
  await choose("Bob");
  instead[`GET /api/v1/people/members/${SAM.id}`] = always(() => problem(503, "unavailable", true));
  await act(() => queryClient.invalidateQueries({ queryKey: ["members", "detail"] }));
  expect(dialog().getByLabelText<HTMLInputElement>(t["transfer.search"]).value).toBe(BOB.name);
  press(t["transfer.submit"], dialog());
  await dialog().findByText(fill(t["transfer.done.one"], { new: BOB.name }));
});

test.each([
  ["O2", "forbidden", w["org.refused.title"]],
  ["O3", "two-step-needed", w["two-step.title"]],
])("%s: the list or a transfer refused with %s takes the page", async (_state, code, title) => {
  await open();
  await openTransfer(...all);
  await choose("Bob");
  instead[move(2)] = [() => problem(403, code)];
  press(t["transfer.submit"], dialog());
  await screen.findByRole("heading", { level: 1, name: title });
  expect(sent(3)).toHaveLength(0);
  cleanup();
  instead = { [LIST]: [() => problem(403, code)] };
  history.replaceState(null, "", `/organisation/people/${SAM.id}`);
  render(
    <QueryClientProvider client={createQueryClient({ retryDelay: () => 0, onError: onApiError })}>
      <PersonPage id={SAM.id} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: title });
});

test("a session that ended during a transfer sends them to sign in, and no more items are sent", async () => {
  await open();
  await openTransfer(...all);
  await choose("Bob");
  instead[move(2)] = [() => problem(401, "unauthenticated")];
  press(t["transfer.submit"], dialog());
  await waitFor(() => expect(navigation.assign).toHaveBeenCalledWith(expect.stringContaining("/auth/login")));
  expect(sent(3)).toHaveLength(0);
});
