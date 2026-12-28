// @vitest-environment happy-dom
import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { MouseEvent, ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { catalogue } from "../src/messages/catalogue";
import { peopleWords as w } from "../src/messages/people-words";
import { personWords as p } from "../src/messages/person-words";
import { fill } from "../src/messages/words";
import { PeoplePage } from "../src/organisation/people-page";
import { PersonPage } from "../src/organisation/person-page";
import { navigation, onApiError, resetForTests } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";

// Independent tests for plan 3.9 (jit): timing, focus, retries and an older platform. The ids in the comments are the
// states of design/people-admin.md.
type LinkProps = { to: string; params?: Record<string, string>; children: ReactNode; onClick?: () => void; className?: string };
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select: (l: { pathname: string }) => string }) => select({ pathname: location.pathname }),
  Outlet: () => null,
  Link: ({ to, params, children, onClick, className }: LinkProps) => (
    <a
      href={to.replace(/\$(\w+)/g, (_, name: string) => params?.[name] ?? "")}
      className={className}
      onClick={(event: MouseEvent) => {
        event.preventDefault();
        onClick?.();
      }}
    >
      {children}
    </a>
  ),
}));

type Member = { id: string; name?: string; email?: string; status: "active" | "deactivated"; admin: boolean };
const ALICE: Member = { id: "0a5c1f2e-1111-4a11-8a11-000000000001", name: "Alice Example", email: "alice@example.test", status: "active", admin: true };
const BOB: Member = { id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", name: "Bob Example", email: "bob@example.test", status: "active", admin: false };
const CAROL: Member = { id: "2c5e0000-0000-4000-8000-000000000003", name: "Carol Example", email: "carol@example.test", status: "active", admin: false };
const bob = { person: BOB.name!, email: BOB.email! };
const MEMBERS = "/api/v1/people/members";
const INVITES = "/api/v1/people/invites";
const CHANGE: Record<string, Partial<Member>> = {
  "reset-password": {},
  "make-admin": { admin: true },
  "remove-admin": { admin: false },
  deactivate: { status: "deactivated", admin: false },
  reactivate: { status: "active" },
};

type Reply = () => Response | Error | Promise<Response>;
let people: Member[];
/** How many people one page of the list holds. */
let pageSize: number;
/** False for a platform from before the members routes. */
let hasMembers: boolean;
let seen: { call: string; key: string | null }[];
/** Answers given in place of the service's own, by "METHOD path", in order. */
let instead: Record<string, Reply[]>;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string, more: object = {}) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable: false, ...more }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

function service(method: string, url: URL): Response {
  const path = url.pathname;
  if (path === "/auth/me") return json(200, { personId: ALICE.id, name: ALICE.name, email: ALICE.email, organisation: "Development" });
  if (path === "/auth/logout") return new Response(null, { status: 204 });
  if (path === "/api/v1/people/me") return json(200, { admin: true });
  if (path === INVITES) return method === "POST" ? json(201, { id: "3d000000-0000-4000-8000-000000000004", status: "invited" }) : json(200, { items: [] });
  // Kong's own answer for a path it has no route for.
  if (!hasMembers) return json(404, { message: "no Route matched with those values" });
  if (!people.find((one) => one.id === ALICE.id)!.admin) return problem(403, "forbidden");
  if (path.startsWith("/api/v1/owners/")) return json(200, { items: [] });
  if (path === MEMBERS) {
    const from = Number(url.searchParams.get("pageToken") ?? 0);
    const next = from + pageSize;
    return json(200, { items: people.slice(from, next), ...(next < people.length && { nextPageToken: String(next) }) });
  }
  const [id, change] = path.slice(MEMBERS.length + 1).split("/");
  const at = people.findIndex((one) => one.id === id);
  if (at < 0) return problem(404, "not-found");
  if (method === "GET") return json(200, people[at]);
  people = people.with(at, { ...people[at]!, ...CHANGE[change!]! });
  return json(200, { id });
}

beforeEach(() => {
  sessionStorage.clear();
  resetForTests();
  document.head.innerHTML = "";
  navigation.assign = vi.fn();
  people = [ALICE, BOB];
  pageSize = 500;
  hasMembers = true;
  seen = [];
  instead = {};
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    const url = new URL(request.url);
    const call = `${request.method} ${url.pathname}`;
    seen.push({ call, key: request.headers.get("idempotency-key") });
    const next = await (instead[call]?.shift() ?? (() => service(request.method, url)))();
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
});

const LIST = `GET ${MEMBERS}`;
const post = (id: string, change: string) => `POST ${MEMBERS}/${id}/${change}`;
const calls = (call: string) => seen.filter((one) => one.call === call);
const keys = (call: string) => new Set(calls(call).map(({ key }) => key));
function held(make: () => Response) {
  let go = () => {};
  const promise = new Promise<Response>((resolve) => (go = () => resolve(make())));
  return { answer: () => promise, go: () => go() };
}
const own = (call: string) => {
  const [method, path] = call.split(" ") as [string, string];
  return service(method, new URL(path, location.origin));
};

function show(page: ReactNode) {
  const queryClient = createQueryClient({ retryDelay: () => 0, onError: onApiError });
  const inClient = (what: ReactNode) => <QueryClientProvider client={queryClient}>{what}</QueryClientProvider>;
  const { rerender } = render(inClient(page));
  return (next: ReactNode) => rerender(inClient(next));
}
/** Opens someone's page, once it offers what can be done. */
async function open(who: Member) {
  const go = show(<PersonPage id={who.id} />);
  await screen.findByRole("heading", { level: 1, name: who.name! });
  await screen.findByText(p["person.status"]);
  return go;
}
const button = (name: string) => screen.queryByRole("button", { name });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
function change(openWord: string, submitWord: string) {
  press(openWord);
  fireEvent.click(within(screen.getByRole("group")).getByRole("button", { name: submitWord }));
}
/** The admin goes to another window and comes back, which reads everything on the page again. */
const comeBack = () =>
  act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
const rows = () => within(screen.getByLabelText(w["people.heading"], { selector: "section" })).queryAllByRole("listitem", { hidden: true });
const dialog = () => within(screen.getByRole("dialog"));
async function sendInvite(email: string) {
  fireEvent.click(await screen.findByRole("button", { name: w["invite.open"] }));
  for (const [label, value] of [["invite.first", "Zoe"], ["invite.last", "Last"], ["invite.email", email]] as const)
    fireEvent.change(dialog().getByLabelText(w[label]), { target: { value } });
  fireEvent.click(dialog().getByRole("button", { name: w["invite.submit"] }));
}

test("jit list-down: with the list of people down, coming back to the window keeps the open question and the focus in it", async () => {
  // The first read and its three retries.
  instead[LIST] = Array.from({ length: 4 }, () => () => problem(503, "unavailable", { retryable: true }));
  await open(BOB);
  expect(calls(LIST)).toHaveLength(4);
  press(p["deactivate.open"]);
  expect(document.activeElement!.textContent).toBe(w["ask.keep"]);
  // The list is still slow when it is read again; the person's own answer comes at once.
  const slow = held(() => own(LIST));
  instead[LIST] = [slow.answer];
  await comeBack();
  await waitFor(() => expect(calls(LIST)).toHaveLength(5));
  await settle();
  expect(screen.queryByRole("group", { name: fill(p["deactivate.ask"], bob) })).not.toBeNull();
  expect(document.activeElement!.textContent).toBe(w["ask.keep"]);
  slow.go();
  await settle();
  expect(screen.queryByRole("group", { name: fill(p["deactivate.ask"], bob) })).not.toBeNull();
  expect(document.activeElement!.textContent).toBe(w["ask.keep"]);
});

test("jit same-key: a reset whose first try is still running is asked for again with one key, and the next reset has its own", async () => {
  await open(BOB);
  const reset = post(BOB.id, "reset-password");
  instead[reset] = [
    () => new Error("connection lost"),
    () => problem(409, "idempotency-in-progress"),
    () => problem(409, "idempotency-in-progress"),
  ];
  change(p["reset.open"], p["reset.submit"]);
  await screen.findByText(fill(p["reset.done"], bob));
  expect(screen.queryByText(w["change.failed.title"])).toBeNull();
  expect(calls(reset)).toHaveLength(4);
  expect(keys(reset).size).toBe(1);
  expect([...keys(reset)][0]).toBeTruthy();
  change(p["reset.open"], p["reset.submit"]);
  await waitFor(() => expect(calls(reset)).toHaveLength(5));
  await screen.findByText(fill(p["reset.done"], bob));
  expect(keys(reset).size).toBe(2);
});

test("jit retry-other-question: Try again sends the change that failed, once, not the one being asked about", async () => {
  await open(BOB);
  const reset = post(BOB.id, "reset-password");
  const wait = held(() => own(reset));
  instead[reset] = [() => problem(504, "deadline-exceeded"), wait.answer];
  change(p["reset.open"], p["reset.submit"]);
  await screen.findByText(w["change.failed.title"]);
  press(p["deactivate.open"]);
  const again = screen.getByRole("button", { name: w["ask.retry"] });
  act(() => {
    again.click();
    again.click();
  });
  // D6: what is in flight is the reset, and nothing else can start.
  await waitFor(() => expect(screen.getByRole("group", { name: fill(p["reset.ask"], bob) })).toBeTruthy());
  expect(screen.queryByText(w["change.failed.title"])).toBeNull();
  press(w["ask.busy"]);
  press(p["deactivate.open"]);
  press(p["admin.make.open"]);
  expect(screen.getAllByRole("group")).toHaveLength(1);
  wait.go();
  await screen.findByText(fill(p["reset.done"], bob));
  await settle();
  expect(calls(reset)).toHaveLength(2);
  expect(keys(reset).size).toBe(1);
  expect(seen.filter(({ call }) => call.startsWith("POST") && call !== reset)).toHaveLength(0);
  expect(document.activeElement!.textContent).toContain(fill(p["reset.done"], bob));
});

test.each([
  ["worked", () => json(200, { id: BOB.id })],
  ["timed out after it was done", () => problem(504, "deadline-exceeded")],
])("jit leave-mid-change: back on the list, a deactivation that %s shows there, below the active people", async (_how, answer) => {
  people = [ALICE, BOB, CAROL];
  const go = await open(BOB);
  const wait = held(() => {
    own(post(BOB.id, "deactivate"));
    return answer();
  });
  instead[post(BOB.id, "deactivate")] = [wait.answer];
  change(p["deactivate.open"], p["deactivate.submit"]);
  await waitFor(() => expect(calls(post(BOB.id, "deactivate"))).toHaveLength(1));
  go(<PeoplePage />);
  await waitFor(() => expect(rows()).toHaveLength(3));
  await settle();
  expect(rows()[1]!.textContent).toContain(BOB.name);
  expect(rows()[1]!.textContent).toContain(w["status.active"]);
  wait.go();
  await waitFor(() => expect(rows()[2]?.textContent).toContain(w["status.deactivated"]));
  expect(rows()[2]!.textContent).toContain(BOB.name);
  expect(within(rows()[2]!).getByRole("link", { name: BOB.name! }).getAttribute("href")).toBe(`/organisation/people/${BOB.id}`);
});

test("jit paged-admins: another admin on the list's second page counts, until they stop being one", async () => {
  people = [ALICE, CAROL, { ...BOB, admin: true }];
  pageSize = 2;
  await open(ALICE);
  expect(screen.queryByText(p["last-admin.note"])).toBeNull();
  expect(button(p["admin.remove.open"])).not.toBeNull();
  expect(button(p["deactivate.open"])).not.toBeNull();
  // Someone removes the other admin meanwhile (D4).
  people = [ALICE, CAROL, BOB];
  await comeBack();
  await screen.findByText(p["last-admin.note"]);
  expect(button(p["admin.remove.open"])).toBeNull();
  expect(button(p["deactivate.open"])).toBeNull();
});

test("jit invite-view: an invite refused for a deactivated person links to their page and forgets what was typed", async () => {
  people = [ALICE, { ...BOB, status: "deactivated" }];
  show(<PeoplePage />);
  await waitFor(() => expect(rows()).toHaveLength(2));
  instead[`POST ${INVITES}`] = [() => problem(409, "member-deactivated", { personId: BOB.id })];
  await sendInvite(BOB.email!);
  await dialog().findByText(fill(w["invite.deactivated.title"], { email: BOB.email! }));
  // What was typed stays until then.
  expect((dialog().getByLabelText(w["invite.email"]) as HTMLInputElement).value).toBe(BOB.email);
  expect(JSON.stringify({ ...sessionStorage })).toContain(BOB.email);
  const view = dialog().getByRole("link", { name: w["invite.view"] });
  expect(view.getAttribute("href")).toBe(`/organisation/people/${BOB.id}`);
  fireEvent.click(view);
  expect(JSON.stringify({ ...sessionStorage })).not.toContain(BOB.email);
});

test("jit older-platform: with no members routes the list says it failed, and an invite still goes", async () => {
  hasMembers = false;
  show(<PeoplePage />);
  await screen.findByText(w["people.failed.title"]);
  expect(rows()).toHaveLength(0);
  expect(screen.queryByText(w["people.none"])).toBeNull();
  expect(screen.queryByText(w["org.refused.title"])).toBeNull();
  await sendInvite("zoe@example.test");
  await dialog().findByText(fill(w["invite.done"], { email: "zoe@example.test" }));
  expect(calls(`POST ${INVITES}`)).toHaveLength(1);
});

test("jit sign-out-failed: deactivating yourself when the sign-out fails says so, and never that you are signed out", async () => {
  people = [ALICE, { ...BOB, admin: true }];
  show(<ShellLayout><PersonPage id={ALICE.id} /></ShellLayout>);
  await screen.findByText(p["person.status"]);
  instead["POST /auth/logout"] = [() => problem(502, "logout-failed")];
  change(p["deactivate.open"], p["deactivate.submit"]);
  await screen.findByText(catalogue["logout-failed"]!.title);
  // How things are now: no longer an admin (O2).
  await screen.findByRole("heading", { level: 1, name: w["org.refused.title"] });
  expect(calls(post(ALICE.id, "deactivate"))).toHaveLength(1);
  expect(navigation.assign).not.toHaveBeenCalledWith("/signed-out");
});
