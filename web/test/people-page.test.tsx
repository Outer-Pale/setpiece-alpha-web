// @vitest-environment happy-dom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { peopleWords as w } from "../src/messages/people-words";
import { fill, words } from "../src/messages/words";
import { PeoplePage } from "../src/organisation/people-page";
import { navigation, onApiError, resetForTests } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";

// Organisation settings, People and Invite (plan 3.8), through the real API layer and a small `people` behind a fake fetch.
// The ids in the test names are the states of design/people-admin.md.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select: (l: { pathname: string }) => string }) => select({ pathname: location.pathname }),
  Outlet: () => null,
  Link: ({ to, params, children, ...rest }: { to: string; params?: { id: string }; children: ReactNode }) => (
    <a href={to.replace("$id", params?.id ?? "")} {...rest}>{children}</a>
  ),
}));

const ALICE = { id: "0a5c1f2e-1111-4a11-8a11-000000000001", name: "Alice Example", email: "alice@example.test" };
const BOB = { id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", name: "Bob Example", email: "bob@example.test" };
type Invite = { id: string; name: string; email: string; status: "invited" | "expired"; sentAt: string; expiresAt: string };
type Route = "me" | "admin" | "people" | "invites" | "send" | "resend" | "cancel";

let people: { id: string; name?: string; email?: string; status?: "deactivated"; admin?: boolean }[];
let invites: Invite[];
let made: number;
let seen: { route: Route; request: Request; body: unknown }[];
let queued: Partial<Record<Route, (() => Response | Error | Promise<Response>)[]>>;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string, retryable = false, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable, ...extra }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const newInvite = (firstName: string, lastName: string, email: string, status: Invite["status"] = "invited"): Invite => ({
  id: `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`,
  name: `${firstName} ${lastName}`,
  email,
  status,
  sentAt: "2026-12-28T12:00:00.000Z",
  expiresAt: "2027-01-04T12:00:00.000Z",
});
const answer = ({ id, status, sentAt, expiresAt }: Invite) => ({ id, status, sentAt, expiresAt });

function routeOf(method: string, path: string): Route {
  if (path === "/auth/me") return "me";
  if (path === "/api/v1/people/me") return "admin";
  if (path === "/api/v1/people/members") return "people";
  if (method === "DELETE") return "cancel";
  if (path.endsWith("/resend")) return "resend";
  if (path === "/api/v1/people/invites") return method === "POST" ? "send" : "invites";
  throw new Error(`no route for ${method} ${path}`);
}
const own: Record<Route, (path: string, body: { firstName: string; lastName: string; email: string }) => Response> = {
  me: () => json(200, { personId: ALICE.id, name: ALICE.name, email: ALICE.email, organisation: "Development" }),
  admin: () => json(200, { admin: true }),
  people: () => json(200, { items: people.map((one) => ({ status: "active", admin: one.id === ALICE.id, ...one })) }),
  invites: () => json(200, { items: invites }),
  send: (_path, { firstName, lastName, email }) => {
    const invite = newInvite(firstName, lastName, email);
    invites.push(invite);
    return json(201, answer(invite));
  },
  resend: (path) => {
    const at = invites.findIndex((invite) => path.includes(invite.id));
    if (at < 0) return problem(404, "not-found");
    invites[at] = { ...invites[at]!, id: newInvite("", "", "").id, status: "invited" };
    return json(200, answer(invites[at]));
  },
  cancel: (path) => {
    const at = invites.findIndex((invite) => path.includes(invite.id));
    if (at < 0) return problem(404, "not-found");
    return json(200, { id: invites.splice(at, 1)[0]!.id });
  },
};

beforeEach(() => {
  sessionStorage.clear();
  resetForTests();
  history.replaceState(null, "", "/organisation/people");
  document.head.innerHTML = "";
  navigation.assign = vi.fn();
  people = [BOB, ALICE];
  invites = [];
  made = 0;
  seen = [];
  queued = {};
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    const path = new URL(request.url).pathname;
    const route = routeOf(request.method, path);
    const body: unknown = request.method === "POST" ? await request.clone().json() : undefined;
    seen.push({ route, request, body });
    const next = await (queued[route]?.shift() ?? (() => own[route](path, body as never)))();
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const once = (route: Route, ...answers: (() => Response | Error | Promise<Response>)[]) => (queued[route] = [...(queued[route] ?? []), ...answers]);
const calls = (route: Route) => seen.filter((call) => call.route === route);
const keys = (route: Route) => calls(route).map(({ request }) => request.headers.get("idempotency-key"));
/** An answer that waits until it is let go. */
function held(make: () => Response) {
  let go = () => {};
  const promise = new Promise<Response>((resolve) => (go = () => resolve(make())));
  return { answer: () => promise, go: () => go() };
}

function open(inShell = false) {
  const queryClient = createQueryClient({ retryDelay: () => 0, onError: onApiError });
  render(<QueryClientProvider client={queryClient}>{inShell ? <ShellLayout><PeoplePage /></ShellLayout> : <PeoplePage />}</QueryClientProvider>);
}
const press = (name: string, within_: ReturnType<typeof within> | typeof screen = screen) => fireEvent.click(within_.getByRole("button", { name }));
const row = async (text: string) => {
  const found = await screen.findByText(text);
  return found.closest("li")!;
};
const openMenu = () => fireEvent.pointerDown(screen.getByTestId("person-name").closest("button")!, { button: 0, ctrlKey: false });
const dialog = () => within(screen.getByRole("dialog"));
const typeIn = (label: string, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
function fillIn(firstName: string, lastName: string, email: string) {
  typeIn(w["invite.first"], firstName);
  typeIn(w["invite.last"], lastName);
  typeIn(w["invite.email"], email);
}
async function openInvite() {
  open();
  await row(BOB.name);
  press(w["invite.open"]);
}
async function invitePerson(firstName: string, lastName: string, email: string) {
  fillIn(firstName, lastName, email);
  press(w["invite.submit"], dialog());
}

test("P1, P2: everyone and every invite in order of name, with their status; the admin's own row says so", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test"), newInvite("Anna", "Old", "anna@example.test", "expired")];
  const wait = held(() => json(200, { items: invites }));
  once("invites", wait.answer);
  open();
  expect(screen.getByRole("heading", { level: 1, name: w["org.heading"] })).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: w["people.heading"] })).toBeTruthy();
  expect(screen.getByText(w["people.loading"])).toBeTruthy();
  await waitFor(() => expect(calls("people")).toHaveLength(1));
  expect(screen.queryByRole("listitem")).toBeNull();
  wait.go();
  await row(BOB.name);
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    expect.stringContaining(`${fill(w["people.you"], { person: ALICE.name })}${ALICE.email}${w["people.admin"]}${w["status.active"]}`),
    expect.stringContaining(`Anna Oldanna@example.test${w["status.expired"]}`),
    expect.stringContaining(`${BOB.name}${BOB.email}${w["status.active"]}`),
    expect.stringContaining(`Zoe Lastzoe@example.test${w["status.invited"]}`),
  ]);
  expect(screen.queryByText(w["people.none"])).toBeNull();
});

test("P2: deactivated people come last, and only people who have joined have a page to open", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test")];
  people = [{ ...BOB, status: "deactivated" }, ALICE, { id: "2c5e0000-0000-4000-8000-000000000003", name: "Cat Other", admin: true }];
  open();
  await row(BOB.name);
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    expect.stringContaining(ALICE.name),
    expect.stringContaining(`Cat Other${w["people.admin"]}${w["status.active"]}`),
    expect.stringContaining("Zoe Last"),
    `${BOB.name}${BOB.email}${w["status.deactivated"]}`,
  ]);
  expect(screen.getByRole("link", { name: BOB.name }).getAttribute("href")).toBe(`/organisation/people/${BOB.id}`);
  expect(screen.queryByRole("link", { name: "Zoe Last" })).toBeNull();
});

test("P3: only the admin", async () => {
  people = [ALICE];
  open();
  await screen.findByText(w["people.none"]);
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
});

test("P4, P5: searching finds invited people too, and says when nobody matches", async () => {
  invites = [newInvite("Zoë", "Last", "zoe@example.test")];
  open();
  await row(BOB.name);
  fireEvent.change(screen.getByLabelText(w["people.search"]), { target: { value: "zoe" } });
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByText(w["people.results.one"])).toBeTruthy();
  fireEvent.change(screen.getByLabelText(w["people.search"]), { target: { value: " nobody " } });
  expect(screen.queryByRole("listitem")).toBeNull();
  expect(screen.getByText(fill(w["people.nobody.title"], { query: "nobody" }))).toBeTruthy();
});

test.each(["people", "invites"] as const)("P6: when %s can't be read there are no rows and never 'nobody'; Try again reads it", async (route) => {
  people = [ALICE];
  once(route, () => problem(500, "internal-error"));
  open();
  await screen.findByText(w["people.failed.title"]);
  expect(screen.queryByRole("listitem")).toBeNull();
  expect(screen.queryByText(w["people.none"])).toBeNull();
  press(w["ask.retry"]);
  await screen.findByRole("listitem");
  expect(screen.queryByText(w["people.failed.title"])).toBeNull();
});

test("O2: someone who isn't an admin gets the refusal in place of the page, once, and the menu item goes", async () => {
  once("invites", () => problem(403, "forbidden"));
  open(true);
  await screen.findByRole("heading", { level: 1, name: w["org.refused.title"] });
  expect(screen.queryByRole("button", { name: w["invite.open"] })).toBeNull();
  expect(screen.getByRole("link", { name: words["action.to-list"] })).toBeTruthy();
  expect(calls("invites")).toHaveLength(1);
  expect(document.activeElement!.getAttribute("role")).toBe("alert");
  openMenu();
  await screen.findByRole("menuitem", { name: words["menu.profile"] });
  expect(screen.queryByRole("menuitem", { name: w["org.menu"] })).toBeNull();
});

test("O2: an admin removed while the page is open meets it on the next change", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test")];
  open();
  await row("Zoe Last");
  once("resend", () => problem(403, "forbidden"));
  const again = screen.getByRole("button", { name: fill(w["resend.label"], { person: "Zoe Last" }) });
  again.focus();
  fireEvent.click(again);
  const heading = await screen.findByRole("heading", { name: w["org.refused.title"] });
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement!.contains(heading) || heading.contains(document.activeElement)).toBe(true);
});

test("O3: an admin without two-step sign-in is sent to sign in for it and back here, and the menu item stays", async () => {
  history.replaceState(null, "", "/organisation/people?a=1");
  document.head.innerHTML = '<meta name="support-contact" content="Sam">';
  once("invites", () => problem(403, "two-step-needed"));
  open(true);
  const heading = await screen.findByRole("heading", { level: 1, name: w["two-step.title"] });
  expect(screen.getByRole("alert").contains(heading)).toBe(true);
  expect(screen.getByText(w["two-step.body"])).toBeTruthy();
  expect(screen.queryByText(fill(words["contact.help"], { contact: "Sam" }))).toBeNull();
  expect(screen.queryByRole("button", { name: w["invite.open"] })).toBeNull();
  expect(calls("invites")).toHaveLength(1);
  expect(navigation.assign).not.toHaveBeenCalled();
  press(w["two-step.submit"]);
  const to = new URL(vi.mocked(navigation.assign).mock.calls[0]![0], location.origin);
  expect([to.pathname, Object.fromEntries(to.searchParams)]).toEqual(["/auth/login", { return_to: "/organisation/people?a=1#two-step", two_step: "1" }]);
  openMenu();
  await screen.findByRole("menuitem", { name: w["org.menu"] });
});

test("O3: coming back to the tab, from a phone say, leaves the message as it is", async () => {
  once("invites", () => problem(403, "two-step-needed"));
  open();
  await screen.findByRole("heading", { level: 1, name: w["two-step.title"] });
  const button = screen.getByRole("button", { name: w["two-step.submit"] });
  button.focus();
  await act(async () => {
    window.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(calls("invites")).toHaveLength(1);
  expect(document.activeElement).toBe(button);
  expect(button.isConnected).toBe(true);
});

test("O4: refused again straight after signing in for it, the page says so and waits to be asked", async () => {
  history.replaceState(null, "", "/organisation/people#two-step");
  document.head.innerHTML = '<meta name="support-contact" content="Sam">';
  once("invites", () => problem(403, "two-step-needed"));
  open();
  await screen.findByRole("heading", { level: 1, name: w["two-step.stalled.title"] });
  expect(screen.getByText(w["two-step.stalled.body"])).toBeTruthy();
  expect(screen.getByText(fill(words["contact.help"], { contact: "Sam" }))).toBeTruthy();
  expect(navigation.assign).not.toHaveBeenCalled();
  press(w["two-step.submit"]);
  expect(vi.mocked(navigation.assign).mock.calls[0]![0]).toContain("%23two-step&two_step=1");
});

test("O3: a change refused for want of two-step sign-in takes the page's place", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test")];
  open();
  await row("Zoe Last");
  once("resend", () => problem(403, "two-step-needed"));
  press(fill(w["resend.label"], { person: "Zoe Last" }));
  await screen.findByRole("heading", { level: 1, name: w["two-step.title"] });
  expect(calls("resend")).toHaveLength(1);
});

test.each([
  ["an admin", () => json(200, { admin: true }), true],
  ["a member", () => json(200, { admin: false }), false],
  ["a platform without the route", () => problem(404, "not-found"), false],
  ["no answer", () => new TypeError("fetch failed"), false],
])("the menu for %s", async (_who, admin, shows) => {
  once("admin", admin, admin, admin, admin);
  open(true);
  await row(BOB.name);
  await new Promise((resolve) => setTimeout(resolve, 20));
  openMenu();
  await screen.findByRole("menuitem", { name: words["menu.profile"] });
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(
    shows ? [words["menu.profile"], w["org.menu"], words["action.sign-out"]] : [words["menu.profile"], words["action.sign-out"]],
  );
});

test("I1, I4: an admin invites two people without closing the dialog, and both show as Invited", async () => {
  await openInvite();
  await invitePerson(" Zoe ", "Last", " zoe@example.test ");
  await dialog().findByText(fill(w["invite.done"], { email: "zoe@example.test" }));
  expect(calls("send")[0]!.body).toEqual({ firstName: "Zoe", lastName: "Last", email: "zoe@example.test" });
  expect((dialog().getByLabelText(w["invite.email"]) as HTMLInputElement).value).toBe("");
  expect(document.activeElement!.textContent).toContain(w["invite.done.body"]);
  await invitePerson("Yan", "Next", "yan@example.test");
  await dialog().findByText(fill(w["invite.done"], { email: "yan@example.test" }));
  press(w["invite.close"], dialog());
  expect((await row("Zoe Last")).textContent).toContain(w["status.invited"]);
  expect((await row("Yan Next")).textContent).toContain(w["status.invited"]);
  expect(new Set(keys("send")).size).toBe(2);
  expect(sessionStorage.length).toBe(0);
});

test("I2: nothing is sent while a field is empty or the email isn't one", async () => {
  await openInvite();
  await invitePerson("", " ", "zoe");
  for (const text of ["invite.first.required", "invite.last.required", "invite.email.invalid"] as const) expect(dialog().getByText(w[text])).toBeTruthy();
  expect(document.activeElement).toBe(dialog().getByLabelText(w["invite.first"]));
  typeIn(w["invite.email"], "");
  press(w["invite.submit"], dialog());
  expect(dialog().getByText(w["invite.email.required"])).toBeTruthy();
  expect(calls("send")).toHaveLength(0);
});

test("I2: a name the service refuses shows next to its field, with no other message", async () => {
  await openInvite();
  once("send", () => problem(400, "validation-failed", false, { errors: [{ pointer: "/lastName", detail: "pattern" }] }));
  await invitePerson("Zoe", "L<st", "zoe@example.test");
  await dialog().findByText(w["invite.name.invalid"]);
  expect(document.activeElement).toBe(dialog().getByLabelText(w["invite.last"]));
  expect(dialog().queryByRole("alert")).toBeNull();
});

test("I3: an invite in flight can't be sent twice, and says so", async () => {
  await openInvite();
  const wait = held(() => own.send("", { firstName: "Zoe", lastName: "Last", email: "zoe@example.test" }));
  once("send", wait.answer);
  await invitePerson("Zoe", "Last", "zoe@example.test");
  press(await dialog().findByRole("button", { name: w["invite.busy"] }).then((b) => b.textContent!), dialog());
  wait.go();
  await dialog().findByText(fill(w["invite.done"], { email: "zoe@example.test" }));
  expect(calls("send")).toHaveLength(1);
});

test("I5: when the email didn't go it is tried once, what was typed stays, and Try again sends it with the same key", async () => {
  document.head.innerHTML = '<meta name="support-contact" content="Sam">';
  await openInvite();
  once("send", () => problem(503, "email-not-sent", true));
  await invitePerson("Zoe", "Last", "zoe@example.test");
  await dialog().findByText(w["invite.unsent.title"]);
  expect(dialog().getByText(fill(words["contact.help"], { contact: "Sam" }))).toBeTruthy();
  expect(calls("send")).toHaveLength(1);
  expect((dialog().getByLabelText(w["invite.first"]) as HTMLInputElement).value).toBe("Zoe");
  press(w["ask.retry"], dialog());
  await dialog().findByText(fill(w["invite.done"], { email: "zoe@example.test" }));
  expect(new Set(keys("send")).size).toBe(1);
});

test("I3, I5: the fields can't change while an invite is in flight, and Try again goes once they say something else", async () => {
  await openInvite();
  const failing = held(() => problem(503, "email-not-sent", true));
  once("send", failing.answer);
  await invitePerson("Zoe", "Last", "zoe@example.test");
  const email = dialog().getByLabelText(w["invite.email"]) as HTMLInputElement;
  await waitFor(() => expect(email.readOnly).toBe(true));
  failing.go();
  await dialog().findByText(w["invite.unsent.title"]);
  expect(email.readOnly).toBe(false);
  expect(dialog().getByRole("button", { name: w["ask.retry"] })).toBeTruthy();
  typeIn(w["invite.email"], "yan@example.test");
  expect(dialog().queryByRole("button", { name: w["ask.retry"] })).toBeNull();
  typeIn(w["invite.email"], "zoe@example.test");
  press(w["ask.retry"], dialog());
  await dialog().findByText(fill(w["invite.done"], { email: "zoe@example.test" }));
  expect(new Set(keys("send")).size).toBe(1);
});

test("leaving the page while an invite is in flight doesn't open the dialog on the way back", async () => {
  await openInvite();
  const working = held(() => json(201, {}));
  once("send", working.answer);
  await invitePerson("Zoe", "Last", "zoe@example.test");
  cleanup();
  expect(sessionStorage.length).toBe(1);
  working.go();
  await waitFor(() => expect(sessionStorage.length).toBe(0));
  open();
  await row(BOB.name);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a field refused after the dialog was closed has the focus when it opens again, and what was typed is kept", async () => {
  await openInvite();
  const failing = held(() => problem(400, "validation-failed", false, { errors: [{ pointer: "/lastName", detail: "no", code: "pattern" }] }));
  once("send", failing.answer);
  await invitePerson("Zoe", "L<st", "zoe@example.test");
  press(w["invite.close"], dialog());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: w["invite.open"] })));
  failing.go();
  await screen.findByRole("dialog");
  await waitFor(() => expect(document.activeElement).toBe(dialog().getByLabelText(w["invite.last"])));
  expect(sessionStorage.length).toBe(1);
});

test.each([
  ["I6", "already-member", "invite.exists"],
  ["I7", "already-invited", "invite.already"],
  ["I8", "member-deactivated", "invite.deactivated"],
  ["I9", "email-unavailable", "invite.taken"],
] as const)("%s: %s has its own words, is asked once and offers no retry", async (_id, code, key) => {
  await openInvite();
  once("send", () => problem(409, code, false, code.includes("member") ? { personId: BOB.id } : {}));
  await invitePerson("Zoe", "Last", "zoe@example.test");
  await dialog().findByText(fill(w[`${key}.title`], { email: "zoe@example.test" }));
  expect(dialog().getByText(w[`${key}.body`])).toBeTruthy();
  expect(dialog().queryByRole("button", { name: w["ask.retry"] })).toBeNull();
  expect(calls("send")).toHaveLength(1);
  const view = dialog().queryByRole("link", { name: w["invite.view"] });
  if (!code.includes("member")) return expect(view).toBeNull();
  expect(view!.getAttribute("href")).toBe(`/organisation/people/${BOB.id}`);
  view!.addEventListener("click", (event) => event.preventDefault());
  fireEvent.click(view!);
  expect(sessionStorage.length).toBe(0);
});

test("I11: a timeout says it isn't known, and the list is read again", async () => {
  await openInvite();
  const before = calls("invites").length;
  once("send", () => problem(504, "deadline-exceeded"));
  await invitePerson("Zoe", "Last", "zoe@example.test");
  await dialog().findByText(w["invite.unsure"]);
  expect(dialog().getByRole("button", { name: w["ask.retry"] })).toBeTruthy();
  await waitFor(() => expect(calls("invites").length).toBeGreaterThan(before));
});

test("an invite that fails after the dialog was closed opens it again, with what was typed; one that works is said on the page", async () => {
  await openInvite();
  const failing = held(() => problem(503, "email-not-sent", true));
  once("send", failing.answer);
  await invitePerson("Zoe", "Last", "zoe@example.test");
  press(w["invite.close"], dialog());
  expect(screen.queryByRole("dialog")).toBeNull();
  failing.go();
  await screen.findByRole("dialog");
  expect(dialog().getByText(w["invite.unsent.title"])).toBeTruthy();
  expect((dialog().getByLabelText(w["invite.email"]) as HTMLInputElement).value).toBe("zoe@example.test");
  const working = held(() => own.send("", { firstName: "Zoe", lastName: "Last", email: "zoe@example.test" }));
  once("send", working.answer);
  press(w["ask.retry"], dialog());
  press(w["invite.close"], dialog());
  const region = document.querySelector("[role=status]:empty")!;
  expect(region).not.toBeNull();
  working.go();
  expect((await screen.findByText(fill(w["invite.done"], { email: "zoe@example.test" }))).closest("[role=status]")).toBe(region);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("what was typed survives a sign-in round trip", async () => {
  await openInvite();
  once("send", () => problem(401, "unauthenticated"));
  await invitePerson("Zoe", "Last", "zoe@example.test");
  await waitFor(() => expect(navigation.assign).toHaveBeenCalledWith("/auth/login?return_to=%2Forganisation%2Fpeople"));
  cleanup();
  open();
  expect((dialog().getByLabelText(w["invite.email"]) as HTMLInputElement).value).toBe("zoe@example.test");
});

test("what was typed survives a second 401 straight after signing in, which takes the page away", async () => {
  const shell = () => {
    cleanup();
    resetForTests();
    open(true);
  };
  once("send", () => problem(401, "unauthenticated"), () => problem(401, "unauthenticated"));
  open(true);
  await row(BOB.name);
  press(w["invite.open"]);
  await invitePerson("Zoe", "Last", "zoe@example.test");
  await waitFor(() => expect(navigation.assign).toHaveBeenCalledTimes(1));
  shell();
  await screen.findByRole("dialog");
  press(w["invite.submit"], dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(navigation.assign).toHaveBeenCalledTimes(1);
  shell();
  await screen.findByRole("dialog");
  expect((dialog().getByLabelText(w["invite.email"]) as HTMLInputElement).value).toBe("zoe@example.test");
});

test("P8: send again answers above the list, and the row then holds the new invite", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test", "expired")];
  const old = invites[0]!.id;
  open();
  const again = fill(w["resend.label"], { person: "Zoe Last" });
  await screen.findByRole("button", { name: again });
  press(again);
  const done = await screen.findByText(fill(w["resend.done"], { email: "zoe@example.test" }));
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement!.contains(done)).toBe(true);
  expect((await row("Zoe Last")).textContent).toContain(w["status.invited"]);
  press(again);
  await waitFor(() => expect(calls("resend")).toHaveLength(2));
  expect(calls("resend")[0]!.request.url).toContain(old);
  expect(calls("resend")[1]!.request.url).not.toContain(old);
  await screen.findByText(fill(w["resend.done"], { email: "zoe@example.test" }));
});

test("P7, P8: cancelling asks first, on Go back; then the person leaves the list", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test")];
  open();
  const cancel = fill(w["cancel.label"], { person: "Zoe Last" });
  await screen.findByRole("button", { name: cancel });
  press(cancel);
  expect(screen.getByText(fill(w["cancel.ask"], { person: "Zoe Last" }))).toBeTruthy();
  expect(document.activeElement!.textContent).toBe(w["ask.keep"]);
  press(w["ask.keep"]);
  expect(document.activeElement!.getAttribute("aria-label")).toBe(cancel);
  expect(calls("cancel")).toHaveLength(0);
  press(cancel);
  press(w["cancel.submit"]);
  await screen.findByText(fill(w["cancel.done"], { person: "Zoe Last" }));
  expect(screen.queryByText("Zoe Last")).toBeNull();
});

test("one change at a time: while one is in flight no other button fires", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test"), newInvite("Yan", "Next", "yan@example.test")];
  open();
  await row("Zoe Last");
  const wait = held(() => own.resend(invites[0]!.id, {} as never));
  once("resend", wait.answer);
  press(fill(w["resend.label"], { person: "Zoe Last" }));
  await screen.findByRole("button", { name: w["ask.busy"] });
  press(fill(w["resend.label"], { person: "Yan Next" }));
  press(fill(w["cancel.label"], { person: "Yan Next" }));
  expect(screen.queryByText(w["cancel.body"])).toBeNull();
  press(w["invite.open"]);
  await invitePerson("Third", "Person", "third@example.test");
  wait.go();
  await waitFor(() => expect(screen.queryByRole("button", { name: w["ask.busy"] })).toBeNull());
  expect(calls("resend")).toHaveLength(1);
  expect(calls("send")).toHaveLength(0);
});

test("P8: a send again isn't done until the list has been read again", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test")];
  open();
  await row("Zoe Last");
  const reading = held(() => json(200, { items: invites }));
  once("invites", reading.answer);
  press(fill(w["resend.label"], { person: "Zoe Last" }));
  await waitFor(() => expect(calls("invites")).toHaveLength(2));
  expect(screen.queryByText(fill(w["resend.done"], { email: "zoe@example.test" }))).toBeNull();
  reading.go();
  await screen.findByText(fill(w["resend.done"], { email: "zoe@example.test" }));
});

test("P9: the email didn't go, so the last invite still stands; Try again has the same key", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test")];
  open();
  await row("Zoe Last");
  once("resend", () => problem(503, "email-not-sent", true));
  press(fill(w["resend.label"], { person: "Zoe Last" }));
  await screen.findByText(w["email.failed.title"]);
  expect(screen.getByText(new RegExp(w["email.failed.resend"]))).toBeTruthy();
  press(w["ask.retry"]);
  await screen.findByText(fill(w["resend.done"], { email: "zoe@example.test" }));
  expect(keys("resend")).toHaveLength(2);
  expect(new Set(keys("resend")).size).toBe(1);
});

test("P10, P11: a timeout may have done it; trying again then finds the invite gone", async () => {
  invites = [newInvite("Zoe", "Last", "zoe@example.test")];
  open();
  await row("Zoe Last");
  once("cancel", () => {
    invites = [];
    return problem(504, "deadline-exceeded");
  });
  press(fill(w["cancel.label"], { person: "Zoe Last" }));
  press(w["cancel.submit"]);
  await screen.findByText(w["change.failed.title"]);
  await waitFor(() => expect(screen.queryByText("Zoe Last")).toBeNull());
  press(w["ask.retry"]);
  await screen.findByText(fill(w["invite.gone.title"], { person: "Zoe Last" }));
  expect(screen.queryByText(w["change.failed.title"])).toBeNull();
});
