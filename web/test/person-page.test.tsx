// @vitest-environment happy-dom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { peopleWords as w } from "../src/messages/people-words";
import { personWords as p } from "../src/messages/person-words";
import { fill, words } from "../src/messages/words";
import { PersonPage } from "../src/organisation/person-page";
import { navigation, onApiError, resetForTests } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";

// The person page (plan 3.9), through the real API layer and a small `people` behind a fake fetch. The ids in the test
// names are the states of design/people-admin.md.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select: (l: { pathname: string }) => string }) => select({ pathname: location.pathname }),
  Outlet: () => null,
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => <a href={to} {...rest}>{children}</a>,
}));

type Member = { id: string; name?: string; email?: string; status: "active" | "deactivated"; admin: boolean };
const ALICE: Member = { id: "0a5c1f2e-1111-4a11-8a11-000000000001", name: "Alice Example", email: "alice@example.test", status: "active", admin: true };
const BOB: Member = { id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", name: "Bob Example", email: "bob@example.test", status: "active", admin: false };
const MEMBERS = "/api/v1/people/members";
const CHANGE: Record<string, Partial<Member>> = {
  "reset-password": {},
  "make-admin": { admin: true },
  "remove-admin": { admin: false },
  deactivate: { status: "deactivated", admin: false },
  reactivate: { status: "active" },
};

type Reply = () => Response | Error | Promise<Response>;
let people: Member[];
let seen: { method: string; path: string; key: string | null }[];
/** Answers given in place of the service's own, by "METHOD path", in order. */
let instead: Record<string, Reply[]>;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string, retryable = false) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

function service(method: string, path: string): Response {
  if (path === "/auth/me") return json(200, { personId: ALICE.id, name: ALICE.name, email: ALICE.email, organisation: "Development" });
  if (path === "/auth/logout") return new Response(null, { status: 204 });
  if (path === "/api/v1/people/me") return json(200, { admin: true });
  if (!people.find((one) => one.id === ALICE.id)!.admin) return problem(403, "forbidden");
  if (path.startsWith("/api/v1/owners/")) return json(200, { items: [] });
  if (path === MEMBERS) return json(200, { items: people });
  const [id, change] = path.slice(MEMBERS.length + 1).split("/");
  const at = people.findIndex((one) => one.id === id);
  if (at < 0) return problem(404, "not-found");
  if (method === "GET") return json(200, people[at]);
  people[at] = { ...people[at]!, ...CHANGE[change!]! };
  return json(200, { id });
}

beforeEach(() => {
  resetForTests();
  document.head.innerHTML = "";
  navigation.assign = vi.fn();
  people = [ALICE, BOB];
  seen = [];
  instead = {};
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    const { pathname: path } = new URL(request.url);
    seen.push({ method: request.method, path, key: request.headers.get("idempotency-key") });
    const next = await (instead[`${request.method} ${path}`]?.shift() ?? (() => service(request.method, path)))();
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const read = (id: string) => `GET ${MEMBERS}/${id}`;
const post = (id: string, change: string) => `POST ${MEMBERS}/${id}/${change}`;
const calls = (call: string) => seen.filter(({ method, path }) => `${method} ${path}` === call);
const keys = (call: string) => calls(call).map(({ key }) => key);
function held(make: () => Response) {
  let go = () => {};
  const promise = new Promise<Response>((resolve) => (go = () => resolve(make())));
  return { answer: () => promise, go: () => go() };
}

function show(id: string, inShell = false) {
  history.replaceState(null, "", `/organisation/people/${id}`);
  const queryClient = createQueryClient({ retryDelay: () => 0, onError: onApiError });
  const page = <PersonPage id={id} />;
  render(<QueryClientProvider client={queryClient}>{inShell ? <ShellLayout>{page}</ShellLayout> : page}</QueryClientProvider>);
}
async function open(id: string, heading: string, inShell = false) {
  show(id, inShell);
  await screen.findByRole("heading", { level: 1, name: heading });
  await screen.findByText(p["person.status"]);
}
const button = (name: string) => screen.queryByRole("button", { name });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const inQuestion = () => within(screen.getByRole("group"));
/** Asks, then confirms. */
function change(openWord: string, submitWord: string) {
  press(openWord);
  fireEvent.click(inQuestion().getByRole("button", { name: submitWord }));
}
const buttons = () => screen.queryAllByRole("button").map((one) => one.textContent);
const focusHolds = (text: string) => {
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement!.textContent).toContain(text);
};
const bob = { person: BOB.name!, email: BOB.email! };

test("D1: loading, then who they are, their status and what can be done", async () => {
  const wait = held(() => json(200, { items: people }));
  instead[`GET ${MEMBERS}`] = [wait.answer];
  show(BOB.id);
  await screen.findByText(p["person.loading"]);
  expect(buttons()).toEqual([]);
  wait.go();
  await screen.findByRole("heading", { level: 1, name: BOB.name });
  await screen.findByText(BOB.email!);
  expect(screen.queryByText(p["person.loading"])).toBeNull();
  expect(screen.getByText(w["status.active"])).toBeTruthy();
  expect(screen.queryByText(w["people.admin"])).toBeNull();
  expect(buttons()).toEqual([p["reset.open"], p["admin.make.open"], p["deactivate.open"]]);
  expect(screen.getByRole("link", { name: p["person.back"] })).toBeTruthy();
});

test("two people with one name are told apart in the heading", async () => {
  people = [ALICE, BOB, { ...BOB, id: "2c5e0000-0000-4000-8000-000000000003", email: "other@example.test" }];
  await open(BOB.id, `${BOB.name} (${BOB.email})`);
});

test("someone deactivated can only be reactivated; someone with no email address can't be sent a reset", async () => {
  people = [ALICE, { ...BOB, status: "deactivated" }];
  await open(BOB.id, BOB.name!);
  expect(screen.getByText(w["status.deactivated"])).toBeTruthy();
  expect(buttons()).toEqual([p["reactivate.open"]]);
  cleanup();
  people = [ALICE, { id: BOB.id, name: BOB.name!, status: "active", admin: false }];
  await open(BOB.id, BOB.name!);
  expect(screen.getByText(p["reset.no-email"])).toBeTruthy();
  expect(buttons()).toEqual([p["admin.make.open"], p["deactivate.open"]]);
});

test("D2: a person who can't be loaded shows the catalogue's row, and Try again loads them", async () => {
  instead[read(BOB.id)] = Array.from({ length: 4 }, () => () => problem(503, "unavailable", true));
  show(BOB.id);
  fireEvent.click(await screen.findByRole("button", { name: words["action.retry"] }));
  await screen.findByRole("heading", { level: 1, name: BOB.name });
});

test.each([
  ["404", () => problem(404, "not-found")],
  ["400", () => problem(400, "validation-failed")],
])("D3: a wrong address (%s) says they aren't here, after one request", async (_status, reply) => {
  instead[read(BOB.id)] = [reply];
  show(BOB.id);
  await screen.findByRole("heading", { level: 1, name: p["person.gone.title"] });
  expect(screen.getByRole("link", { name: p["person.back"] })).toBeTruthy();
  expect(calls(read(BOB.id))).toHaveLength(1);
});

test("D3: a change to someone who has gone takes the page, and the focus isn't lost", async () => {
  await open(BOB.id, BOB.name!);
  instead[post(BOB.id, "deactivate")] = [() => problem(404, "not-found")];
  const open_ = screen.getByRole("button", { name: p["deactivate.open"] });
  open_.focus();
  change(p["deactivate.open"], p["deactivate.submit"]);
  await screen.findByRole("heading", { level: 1, name: p["person.gone.title"] });
  focusHolds(p["person.gone.title"]);
});

test("D4: the only active admin can't be removed or deactivated, and gets no reset on their own page", async () => {
  people = [ALICE, { ...BOB, admin: true, status: "deactivated" }];
  await open(ALICE.id, ALICE.name!);
  expect(screen.getByText(p["last-admin.note"])).toBeTruthy();
  expect(buttons()).toEqual([]);
});

test("without the list of people the page still works, and the service answers for the last admin (D8)", async () => {
  instead[`GET ${MEMBERS}`] = Array.from({ length: 12 }, () => () => problem(503, "unavailable", true));
  await open(ALICE.id, ALICE.name!);
  expect(screen.queryByText(p["last-admin.note"])).toBeNull();
  instead[post(ALICE.id, "remove-admin")] = [() => problem(409, "last-admin")];
  change(p["admin.remove.open"], p["admin.remove.submit"]);
  await screen.findByText(p["last-admin.title"]);
  expect(button(w["ask.retry"])).toBeNull();
  expect(calls(post(ALICE.id, "remove-admin"))).toHaveLength(1);
});

test("D5: every change asks first, on Go back, which goes back to the button that asked", async () => {
  await open(BOB.id, BOB.name!);
  for (const [openWord, ask] of [
    ["reset.open", "reset.ask"],
    ["admin.make.open", "admin.make.ask"],
    ["deactivate.open", "deactivate.ask"],
  ] as const) {
    press(p[openWord]);
    expect(screen.getByRole("group", { name: fill(p[ask], bob) })).toBeTruthy();
    expect(document.activeElement!.textContent).toBe(w["ask.keep"]);
    press(w["ask.keep"]);
    expect(document.activeElement!.textContent).toBe(p[openWord]);
    expect(screen.queryByRole("group")).toBeNull();
  }
  expect(seen.filter(({ method }) => method === "POST")).toHaveLength(0);
});

test("D5: an admin's questions say what else happens to them", async () => {
  people = [ALICE, { ...BOB, admin: true }];
  await open(BOB.id, BOB.name!);
  press(p["reset.open"]);
  expect(inQuestion().getByText(fill(p["reset.body"], bob))).toBeTruthy();
  expect(inQuestion().getByText(p["reset.body.admin"])).toBeTruthy();
  press(p["deactivate.open"]);
  expect(inQuestion().getByText(p["deactivate.body.owned"])).toBeTruthy();
  expect(inQuestion().getByText(p["deactivate.body.admin"])).toBeTruthy();
});

test("D6, D7: a change in flight can't fire again, nor can another; then the page says it worked and shows it", async () => {
  await open(BOB.id, BOB.name!);
  const wait = held(() => service("POST", `${MEMBERS}/${BOB.id}/deactivate`));
  instead[post(BOB.id, "deactivate")] = [wait.answer];
  change(p["deactivate.open"], p["deactivate.submit"]);
  const saving = await screen.findByRole("button", { name: w["ask.busy"] });
  fireEvent.click(saving);
  press(p["admin.make.open"]);
  press(w["ask.keep"]);
  expect(screen.getByRole("group", { name: fill(p["deactivate.ask"], bob) })).toBeTruthy();
  wait.go();
  await screen.findByText(fill(p["deactivate.done"], bob));
  focusHolds(fill(p["deactivate.done"], bob));
  expect(screen.getByText(w["status.deactivated"])).toBeTruthy();
  expect(buttons()).toEqual([p["reactivate.open"]]);
  expect(calls(post(BOB.id, "deactivate"))).toHaveLength(1);
  // The next change clears the message.
  change(p["reactivate.open"], p["reactivate.submit"]);
  await screen.findByText(fill(p["reactivate.done"], bob));
  expect(screen.queryByText(fill(p["deactivate.done"], bob))).toBeNull();
  expect(screen.getByText(w["status.active"])).toBeTruthy();
});

test("D7: a reset, an admin made and an admin removed each say so", async () => {
  await open(BOB.id, BOB.name!);
  change(p["reset.open"], p["reset.submit"]);
  await screen.findByText(fill(p["reset.done"], bob));
  change(p["admin.make.open"], p["admin.make.submit"]);
  await screen.findByText(fill(p["admin.make.done"], bob));
  expect(screen.queryByText(p["admin.make.later"])).toBeNull();
  expect(screen.getByText(w["people.admin"])).toBeTruthy();
  change(p["admin.remove.open"], p["admin.remove.submit"]);
  await screen.findByText(fill(p["admin.remove.done"], bob));
  expect(screen.queryByText(w["people.admin"])).toBeNull();
});

test("D7: an admin the page doesn't show yet is said to take a few minutes", async () => {
  await open(BOB.id, BOB.name!);
  instead[post(BOB.id, "make-admin")] = [() => json(200, { id: BOB.id })];
  change(p["admin.make.open"], p["admin.make.submit"]);
  await screen.findByText(p["admin.make.later"]);
});

test("D9: a change that timed out can be tried again with the same key, even when the page now offers the opposite", async () => {
  document.head.innerHTML = '<meta name="support-contact" content="Sam">';
  await open(BOB.id, BOB.name!);
  instead[post(BOB.id, "deactivate")] = [
    () => {
      service("POST", `${MEMBERS}/${BOB.id}/deactivate`);
      return problem(504, "deadline-exceeded");
    },
  ];
  change(p["deactivate.open"], p["deactivate.submit"]);
  await screen.findByText(w["change.failed.title"]);
  focusHolds(w["change.failed.body"]);
  expect(screen.getByText(fill(words["contact.help"], { contact: "Sam" }))).toBeTruthy();
  await screen.findByRole("button", { name: p["reactivate.open"] });
  press(w["ask.retry"]);
  await screen.findByText(fill(p["deactivate.done"], bob));
  expect(calls(post(BOB.id, "deactivate"))).toHaveLength(2);
  expect(new Set(keys(post(BOB.id, "deactivate"))).size).toBe(1);
});

test("D9: when the page can't load again either, there is one Try again, and it does both", async () => {
  await open(BOB.id, BOB.name!);
  instead[post(BOB.id, "deactivate")] = [() => problem(504, "deadline-exceeded")];
  instead[read(BOB.id)] = [() => problem(500, "internal-error")];
  change(p["deactivate.open"], p["deactivate.submit"]);
  await screen.findByText(w["change.failed.title"]);
  await waitFor(() => expect(screen.queryByText(p["person.status"])).toBeNull());
  await waitFor(() => expect(buttons()).toEqual([w["ask.retry"]]));
  const wait = held(() => service("POST", `${MEMBERS}/${BOB.id}/deactivate`));
  instead[post(BOB.id, "deactivate")] = [wait.answer];
  press(w["ask.retry"]);
  await screen.findByText(w["ask.busy"]);
  expect(screen.queryByRole("alert")).toBeNull();
  wait.go();
  await screen.findByText(fill(p["deactivate.done"], bob));
  expect(await screen.findByText(w["status.deactivated"])).toBeTruthy();
});

test("a change that worked, then a page that can't load again: it says both, and never the old status", async () => {
  await open(BOB.id, BOB.name!);
  instead[read(BOB.id)] = Array.from({ length: 4 }, () => () => problem(503, "unavailable", true));
  change(p["deactivate.open"], p["deactivate.submit"]);
  await screen.findByText(fill(p["deactivate.done"], bob));
  expect(screen.queryByText(w["status.active"])).toBeNull();
  const again = screen.getByRole("button", { name: words["action.retry"] });
  again.focus();
  fireEvent.click(again);
  await screen.findByText(w["status.deactivated"]);
  focusHolds(BOB.name!);
});

test("D10: a reset email that didn't go is tried once, and Try again sends it with the same key", async () => {
  await open(BOB.id, BOB.name!);
  instead[post(BOB.id, "reset-password")] = [() => problem(503, "email-not-sent", true)];
  change(p["reset.open"], p["reset.submit"]);
  await screen.findByText(w["email.failed.title"]);
  expect(screen.getByText(fill(w["email.failed.body"], bob))).toBeTruthy();
  expect(calls(post(BOB.id, "reset-password"))).toHaveLength(1);
  press(w["ask.retry"]);
  await screen.findByText(fill(p["reset.done"], bob));
  expect(new Set(keys(post(BOB.id, "reset-password"))).size).toBe(1);
});

test("D11: someone else deactivated them first: nothing was done, the page says so and shows how they are", async () => {
  await open(BOB.id, BOB.name!);
  people = [ALICE, { ...BOB, status: "deactivated" }];
  instead[post(BOB.id, "make-admin")] = [() => problem(409, "member-deactivated")];
  change(p["admin.make.open"], p["admin.make.submit"]);
  await screen.findByText(p["person.stale"]);
  expect(screen.getByRole("alert").textContent).toContain(p["person.stale"]);
  await screen.findByText(w["status.deactivated"]);
  expect(buttons()).toEqual([p["reactivate.open"]]);
  expect(calls(post(BOB.id, "make-admin"))).toHaveLength(1);
});

test("O2: a member who typed the address is refused, once", async () => {
  people = [{ ...ALICE, admin: false }, BOB];
  show(BOB.id);
  await screen.findByRole("heading", { level: 1, name: w["org.refused.title"] });
  expect(calls(read(BOB.id))).toHaveLength(1);
});

test("O3: an admin without two-step sign-in is sent to sign in for it, and back to this person", async () => {
  history.replaceState(null, "", `/organisation/people/${BOB.id}`);
  instead[read(BOB.id)] = [() => problem(403, "two-step-needed")];
  show(BOB.id);
  await screen.findByRole("heading", { level: 1, name: w["two-step.title"] });
  press(w["two-step.submit"]);
  expect(navigation.assign).toHaveBeenCalledWith(`/auth/login?${new URLSearchParams({ return_to: `/organisation/people/${BOB.id}#two-step`, two_step: "1" })}`);
});

test("an admin who stops being one meets O2 with no other message, and the menu item goes", async () => {
  people = [ALICE, { ...BOB, admin: true }];
  await open(ALICE.id, ALICE.name!, true);
  press(p["admin.remove.open"]);
  expect(inQuestion().getByText(p["admin.remove.ask.self"])).toBeTruthy();
  expect(inQuestion().getByText(p["admin.remove.body.self"])).toBeTruthy();
  fireEvent.click(inQuestion().getByRole("button", { name: p["admin.remove.submit"] }));
  await screen.findByRole("heading", { level: 1, name: w["org.refused.title"] });
  fireEvent.pointerDown(screen.getByTestId("person-name").closest("button")!, { button: 0, ctrlKey: false });
  await screen.findByRole("menuitem", { name: words["menu.profile"] });
  expect(screen.queryByRole("menuitem", { name: w["org.menu"] })).toBeNull();
});

test("an admin whose own removal got no clear answer is refused on trying again: O2", async () => {
  people = [ALICE, { ...BOB, admin: true }];
  await open(ALICE.id, ALICE.name!);
  instead[post(ALICE.id, "remove-admin")] = [() => problem(504, "deadline-exceeded"), () => problem(403, "forbidden")];
  change(p["admin.remove.open"], p["admin.remove.submit"]);
  fireEvent.click(await screen.findByRole("button", { name: w["ask.retry"] }));
  await screen.findByRole("heading", { level: 1, name: w["org.refused.title"] });
});

test("deactivating yourself signs out, with nothing said and nothing read in between", async () => {
  people = [ALICE, { ...BOB, admin: true }];
  await open(ALICE.id, ALICE.name!);
  const before = calls(read(ALICE.id)).length;
  press(p["deactivate.open"]);
  expect(inQuestion().getByText(p["deactivate.ask.self"])).toBeTruthy();
  expect(inQuestion().getByText(p["deactivate.body.self"])).toBeTruthy();
  expect(inQuestion().queryByText(p["deactivate.body.owned"])).toBeNull();
  fireEvent.click(inQuestion().getByRole("button", { name: p["deactivate.submit"] }));
  await waitFor(() => expect(navigation.assign).toHaveBeenCalledWith("/signed-out"));
  await act(async () => {});
  expect(calls("POST /auth/logout")).toHaveLength(1);
  expect(calls(read(ALICE.id))).toHaveLength(before);
  expect(screen.queryByText(fill(p["deactivate.done"], { person: ALICE.name! }))).toBeNull();
});

test("deactivating yourself signs out even when the page has gone by then", async () => {
  people = [ALICE, { ...BOB, admin: true }];
  await open(ALICE.id, ALICE.name!);
  const wait = held(() => json(200, { id: ALICE.id }));
  instead[post(ALICE.id, "deactivate")] = [wait.answer];
  change(p["deactivate.open"], p["deactivate.submit"]);
  await waitFor(() => expect(calls(post(ALICE.id, "deactivate"))).toHaveLength(1));
  cleanup();
  wait.go();
  await waitFor(() => expect(navigation.assign).toHaveBeenCalledWith("/signed-out"));
});
