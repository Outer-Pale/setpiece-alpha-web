// @vitest-environment happy-dom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { peopleWords as w } from "../src/messages/people-words";
import { fill, words } from "../src/messages/words";
import { PeoplePage } from "../src/organisation/people-page";
import { navigation, onApiError, resetForTests } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";

// Organisation settings against a `people` service that keeps its own rules: one live invite per email, and an
// Idempotency-Key that replays its first answer and refuses another body. The ids are design/people-admin.md's states.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select: (l: { pathname: string }) => string }) => select({ pathname: location.pathname }),
  Outlet: () => null,
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => <a href={to} {...rest}>{children}</a>,
}));

const ALICE = { id: "0a5c1f2e-1111-4a11-8a11-000000000001", name: "Alice Example", email: "alice@example.test" };
const BOB = { id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", name: "Bob Example", email: "bob@example.test" };
const ZOE = { firstName: "Zoe", lastName: "Last", email: "zoe@example.test" };
type Typed = typeof ZOE;
type Invite = { id: string; name: string; email: string; status: "invited"; sentAt: string; expiresAt: string };
type Call = { method: string; path: string; key: string | null };

let invites: Invite[];
let made: number;
let seen: Call[];
let replies: Map<string, { body: string; status: number; answer: unknown }>;
/** Answers given in place of the service's own, by "METHOD path", in order. */
let instead: Record<string, ((own: () => Response) => Response | Promise<Response>)[]>;

const PEOPLE = "/api/v1/people";
const MEMBERS = "/api/v1/people/members";
const INVITES = "/api/v1/people/invites";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable: false }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const newInvite = ({ firstName, lastName, email }: Typed): Invite => ({
  id: `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`,
  name: `${firstName} ${lastName}`,
  email,
  status: "invited",
  sentAt: "2026-12-28T12:00:00.000Z",
  expiresAt: "2027-01-04T12:00:00.000Z",
});

function send(key: string | null, body: string): Response {
  if (!key) return problem(400, "idempotency-key-required");
  const before = replies.get(key);
  if (before) return before.body === body ? json(before.status, before.answer) : problem(422, "idempotency-key-reused");
  const typed = JSON.parse(body) as Typed;
  if (invites.some((invite) => invite.email === typed.email)) return problem(409, "already-invited");
  const invite = newInvite(typed);
  invites.push(invite);
  const { id, status, sentAt, expiresAt } = invite;
  replies.set(key, { body, status: 201, answer: { id, status, sentAt, expiresAt } });
  return json(201, { id, status, sentAt, expiresAt });
}

function service({ method, path, key }: Call, body: string): Response {
  if (path === "/auth/me") return json(200, { personId: ALICE.id, name: ALICE.name, email: ALICE.email, organisation: "Development" });
  if (path === `${PEOPLE}/me`) return json(200, { admin: true });
  if (path === MEMBERS) return json(200, { items: [BOB, ALICE].map((one) => ({ ...one, status: "active", admin: one === ALICE })) });
  if (path === INVITES) return method === "POST" ? send(key, body) : json(200, { items: invites });
  if (method === "DELETE") {
    const at = invites.findIndex((invite) => path === `${INVITES}/${invite.id}`);
    return at < 0 ? problem(404, "not-found") : json(200, { id: invites.splice(at, 1)[0]!.id });
  }
  throw new Error(`no route for ${method} ${path}`);
}

beforeEach(() => {
  sessionStorage.clear();
  resetForTests();
  history.replaceState(null, "", "/organisation/people");
  document.head.innerHTML = "";
  navigation.assign = vi.fn();
  invites = [];
  made = 0;
  seen = [];
  replies = new Map();
  instead = {};
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    const body = request.method === "POST" ? await request.clone().text() : "";
    const made: Call = { method: request.method, path: new URL(request.url).pathname, key: request.headers.get("idempotency-key") };
    seen.push(made);
    const own = () => service(made, body);
    const other = instead[`${made.method} ${made.path}`]?.shift();
    return other ? other(own) : own();
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const calls = (method: string, path: string) => seen.filter((call) => call.method === method && call.path === path);

function open(inShell = false) {
  const queryClient = createQueryClient({ retryDelay: () => 0, onError: onApiError });
  render(<QueryClientProvider client={queryClient}>{inShell ? <ShellLayout><PeoplePage /></ShellLayout> : <PeoplePage />}</QueryClientProvider>);
}
const dialog = () => within(screen.getByRole("dialog"));
/** The rows of the list, also while the dialog hides them from a screen reader. */
const rows = () => within(screen.getByLabelText(w["people.heading"], { selector: "section" })).queryAllByRole("listitem", { hidden: true });
const rowWith = async (text: string) => {
  await waitFor(() => expect(rows().some((row) => row.textContent.includes(text))).toBe(true));
  return rows().find((row) => row.textContent.includes(text))!;
};
const openInvite = async () => fireEvent.click(await screen.findByRole("button", { name: w["invite.open"] }));
const closeInvite = () => fireEvent.click(dialog().getByRole("button", { name: w["invite.close"] }));
const field = (label: string) => dialog().getByLabelText(label) as HTMLInputElement;
function sendTyped({ firstName, lastName, email }: Typed) {
  fireEvent.change(field(w["invite.first"]), { target: { value: firstName } });
  fireEvent.change(field(w["invite.last"]), { target: { value: lastName } });
  fireEvent.change(field(w["invite.email"]), { target: { value: email } });
  fireEvent.click(dialog().getByRole("button", { name: w["invite.submit"] }));
}

test("jit slow-list: someone invited while the first list is still loading is in the list once it shows", async () => {
  let letGo = () => {};
  // The service read the invites before this one was sent; its answer arrives after.
  instead[`GET ${INVITES}`] = [
    () => {
      const early = json(200, { items: [...invites] });
      return new Promise((resolve) => (letGo = () => resolve(early)));
    },
  ];
  open();
  await waitFor(() => expect(calls("GET", INVITES)).toHaveLength(1));
  await openInvite();
  sendTyped(ZOE);
  await waitFor(() => expect(invites).toHaveLength(1));
  // Let the answer to the send reach the page first.
  await new Promise((resolve) => setTimeout(resolve, 20));
  letGo();
  expect((await rowWith("Zoe Last")).textContent).toContain(w["status.invited"]);
});

test("jit reload-failed: an invite that went is said to have gone even when the list can't be read again after it", async () => {
  open();
  await rowWith(BOB.name);
  await openInvite();
  instead[`GET ${INVITES}`] = [() => problem(500, "internal-error")];
  sendTyped(ZOE);
  await dialog().findByText(fill(w["invite.done"], { email: ZOE.email }));
  expect(dialog().queryByRole("alert")).toBeNull();
  expect(field(w["invite.email"]).value).toBe("");
  closeInvite();
  // P6: the list says it failed, and shows no part of itself.
  await screen.findByText(w["people.failed.title"]);
  expect(rows()).toHaveLength(0);
  expect(screen.queryByText(w["people.none"])).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: w["ask.retry"] }));
  expect((await rowWith("Zoe Last")).textContent).toContain(w["status.invited"]);
  expect(calls("POST", INVITES)).toHaveLength(1);
});

test("jit corrected: an invite sent again with a corrected email is a new action with its own key", async () => {
  invites = [newInvite(ZOE)];
  open();
  await rowWith("Zoe Last");
  await openInvite();
  // The service answers a used key with another body with 422, as the platform does.
  instead[`POST ${INVITES}`] = [
    (own) => {
      const key = seen.at(-1)!.key!;
      const refused = own();
      replies.set(key, { body: JSON.stringify(ZOE), status: 409, answer: {} });
      return refused;
    },
  ];
  sendTyped(ZOE);
  await dialog().findByText(fill(w["invite.already.title"], { email: ZOE.email }));
  expect(field(w["invite.first"]).value).toBe(ZOE.firstName);
  const other = "zoe.last@example.test";
  sendTyped({ ...ZOE, email: other });
  await dialog().findByText(fill(w["invite.done"], { email: other }));
  expect(dialog().queryByText(fill(w["invite.already.title"], { email: ZOE.email }))).toBeNull();
  const keys = calls("POST", INVITES).map((call) => call.key);
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(2);
});

test("jit invite-again: someone whose invite was cancelled can be invited again with the same details", async () => {
  open();
  await rowWith(BOB.name);
  await openInvite();
  sendTyped(ZOE);
  await dialog().findByText(fill(w["invite.done"], { email: ZOE.email }));
  closeInvite();
  await rowWith("Zoe Last");
  fireEvent.click(await screen.findByRole("button", { name: fill(w["cancel.label"], { person: "Zoe Last" }) }));
  fireEvent.click(screen.getByRole("button", { name: w["cancel.submit"] }));
  await screen.findByText(fill(w["cancel.done"], { person: "Zoe Last" }));
  expect(invites).toHaveLength(0);

  await openInvite();
  sendTyped(ZOE);
  await dialog().findByText(fill(w["invite.done"], { email: ZOE.email }));
  closeInvite();
  // With the first invite's key the service would replay its answer and send nothing.
  expect(invites).toHaveLength(1);
  expect((await rowWith("Zoe Last")).textContent).toContain(w["status.invited"]);
  expect(screen.queryByText(fill(w["cancel.done"], { person: "Zoe Last" }))).toBeNull();
});

test("jit too-long: invites too many to read whole are a list that failed, and inviting still works", async () => {
  // Every page says there is another one.
  instead[`GET ${INVITES}`] = Array.from({ length: 200 }, (_, page) => () =>
    json(200, { items: [newInvite({ firstName: "Page", lastName: String(page), email: `page${page}@example.test` })], nextPageToken: `after-${page}` }),
  );
  open();
  await screen.findByText(w["people.failed.title"]);
  expect(calls("GET", INVITES).length).toBeLessThan(200);
  expect(rows()).toHaveLength(0);
  expect(screen.queryByText(w["people.none"])).toBeNull();
  await openInvite();
  sendTyped(ZOE);
  await dialog().findByText(fill(w["invite.done"], { email: ZOE.email }));
});

test("jit same-name: of two invited people with one name, the one asked about is the one cancelled", async () => {
  const first = newInvite({ firstName: "Sam", lastName: "Same", email: "sam.a@example.test" });
  const second = newInvite({ firstName: "Sam", lastName: "Same", email: "sam.b@example.test" });
  invites = [first, second];
  open();
  // Asked about the first, then about the second instead.
  fireEvent.click(within(await rowWith(first.email)).getByRole("button", { name: new RegExp(w["cancel.open"]) }));
  fireEvent.click(within(await rowWith(second.email)).getByRole("button", { name: new RegExp(w["cancel.open"]) }));
  const person = `Sam Same (${second.email})`;
  const row = await rowWith(second.email);
  expect(within(row).getByText(fill(w["cancel.ask"], { person }))).toBeTruthy();
  fireEvent.click(within(row).getByRole("button", { name: w["cancel.submit"] }));
  await screen.findByText(fill(w["cancel.done"], { person }));
  expect(seen.filter((call) => call.method === "DELETE").map((call) => call.path)).toEqual([`${INVITES}/${second.id}`]);
  expect(rows().some((left) => left.textContent.includes(first.email))).toBe(true);
  expect(rows().some((left) => left.textContent.includes(second.email))).toBe(false);
});

test("jit gateway-timeout: a 504 that isn't a Problem, for an invite that went, says it isn't known, and Try again can't invite twice", async () => {
  open();
  await rowWith(BOB.name);
  await openInvite();
  instead[`POST ${INVITES}`] = [
    (own) => {
      own();
      return new Response("<html>504 Gateway Time-out</html>", { status: 504, headers: { "content-type": "text/html" } });
    },
  ];
  sendTyped(ZOE);
  await dialog().findByText(w["invite.unsure"]);
  // The reload shows it, whatever the send answered.
  await rowWith("Zoe Last");
  expect(field(w["invite.email"]).value).toBe(ZOE.email);
  fireEvent.click(dialog().getByRole("button", { name: w["ask.retry"] }));
  await dialog().findByText(fill(w["invite.done"], { email: ZOE.email }));
  expect(new Set(calls("POST", INVITES).map((call) => call.key)).size).toBe(1);
  expect(invites).toHaveLength(1);
});

test("jit refused-invite: an admin removed while the Invite dialog is open gets the refusal in place of the page, and the menu item goes", async () => {
  open(true);
  await rowWith(BOB.name);
  await openInvite();
  instead[`POST ${INVITES}`] = [() => problem(403, "forbidden")];
  sendTyped(ZOE);
  // By role, so it isn't still hidden behind a dialog.
  await screen.findByRole("heading", { level: 1, name: w["org.refused.title"] });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: w["invite.open"] })).toBeNull();
  expect(calls("POST", INVITES)).toHaveLength(1);
  fireEvent.pointerDown(screen.getByTestId("person-name").closest("button")!, { button: 0, ctrlKey: false });
  await screen.findByRole("menuitem", { name: words["menu.profile"] });
  expect(screen.queryByRole("menuitem", { name: w["org.menu"] })).toBeNull();
});
