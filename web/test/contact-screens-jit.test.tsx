// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { contactMeta } from "../../session/src/contact.ts";
import { createQueryClient } from "../src/api/retry";
import { ExamplePage } from "../src/examples/example-page";
import { catalogue } from "../src/messages/catalogue";
import { conflictWords } from "../src/messages/conflict-words";
import { shareWords } from "../src/messages/share-words";
import { fill, words } from "../src/messages/words";
import { Me } from "../src/routes/me";
import { navigation, onApiError, resetForTests, SIGN_IN_MARKER } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";
import { AppError } from "../src/system/app-error";

// Independent tests for plan 1.10 (jit): the contact line on the real screens
// (design/message-catalogue.md, "How to read it", Contact line), with the
// helper's own tag in the page. contact.test.tsx covers the component alone.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select: (l: { pathname: string }) => string }) => select({ pathname: location.pathname }),
  Outlet: () => null,
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const CONTACT = "Sam Lee (sam@example.com)";
const LINE = `Need help? Contact ${CONTACT}.`;
const ID = "019b3a1e-0000-7000-8000-000000000001";
const BOB = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
const ALICE = { personId: "8baad7d9-1b2c-4d3e-8f40-5a6b7c8d9e0f", name: "Alice Test", email: "test-dev@example.test", organisation: "Development" };
const VIEWERS = `/api/v1/examples/${ID}/viewers`;

let routes: Record<string, () => Response>;
let queryClient: QueryClient;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string, retryable = false) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

beforeEach(() => {
  document.head.innerHTML = contactMeta(CONTACT);
  sessionStorage.clear();
  localStorage.clear();
  resetForTests();
  history.replaceState(null, "", "/");
  routes = {
    "GET /auth/me": () => json(200, ALICE),
    [`GET /api/v1/examples/${ID}`]: () => json(200, { id: ID, name: "Plan", version: 1, access: { change: true, share: true } }, { etag: '"1"' }),
    "GET /api/v1/people": () => json(200, { items: [{ id: BOB, name: "Bob Test" }, { id: "carol", name: "Carol Test" }] }),
    [`GET /api/v1/examples/${ID}/holders`]: () => json(200, { items: [{ user: ALICE.personId, relation: "owner" }, { user: BOB, relation: "viewer" }] }),
  };
  navigation.assign = vi.fn<(url: string) => void>();
  queryClient = createQueryClient({ retryDelay: () => 0, onError: onApiError });
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    const route = routes[`${request.method} ${new URL(request.url).pathname}`];
    if (!route) throw new Error(`fake fetch: no route for ${request.method} ${request.url}`);
    return route();
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.innerHTML = "";
});

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
const shell = (page: ReactNode = <p>the page</p>) => wrap(<ShellLayout>{page}</ShellLayout>);

/** The contact line shows once in `region`, straight after `text`. */
function expectLineUnder(region: HTMLElement, text: string) {
  const line = within(region).getByText(LINE);
  expect(line.previousElementSibling?.textContent).toBe(text);
}

/** Opens the Share dialog on the example's page and shares with Bob, or removes him. */
async function sendPerson(action: "share" | "unshare"): Promise<HTMLElement> {
  wrap(<ExamplePage id={ID} />);
  fireEvent.click(await screen.findByRole("button", { name: shareWords["share.submit"] }));
  const dialog = screen.getByRole("dialog");
  if (action === "share") {
    fireEvent.change(within(dialog).getByLabelText(shareWords["share.search"]), { target: { value: "carol" } });
    fireEvent.click(await within(dialog).findByRole("button", { name: /Carol/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: shareWords["share.submit"] }));
  } else {
    fireEvent.click(await within(dialog).findByRole("button", { name: fill(shareWords["holders.remove.label"], { person: "Bob Test" }) }));
    fireEvent.click(within(dialog).getByRole("button", { name: shareWords["unshare.submit"] }));
  }
  return dialog;
}

test("jit 1.10 contact-as-typed: what the operator typed comes through the helper's tag to the screen unchanged", () => {
  const typed = `Zoë "Z" O'Lee <z@example.com> &amp; {contact} $& 01632 960123`;
  document.head.innerHTML = contactMeta(typed);
  render(<AppError error={new Error("boom")} />);
  const alert = screen.getByRole("alert");
  expect(within(alert).getByText(/^Need help\?/).textContent).toBe(`Need help? Contact ${typed}.`);
  expect(within(alert).getByText(/^Need help\?/).children).toHaveLength(0);
});

test.each([
  ["sign-in-stalled", "alert"],
  ["logout-failed", "alert"],
  ["no-organization", "alert"],
  ["no-connection", "status"],
  ["unavailable", "alert"],
] as const)("jit 1.10 contact-shell: the shell shows the contact under the body of %s", async (key, role) => {
  const row = catalogue[key]!;
  if (key === "sign-in-stalled") {
    sessionStorage.setItem(SIGN_IN_MARKER, String(Date.now()));
    routes["GET /auth/me"] = () => problem(401, "unauthenticated");
  }
  if (key === "no-organization") {
    routes["GET /auth/me"] = () => json(200, { ...ALICE, organisation: null });
    routes["GET /api/v1/examples"] = () => problem(403, "no-organization");
  }
  if (key === "no-connection") vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  if (key === "unavailable") routes["GET /auth/me"] = () => problem(503, "unavailable");
  if (key === "logout-failed") {
    routes["POST /auth/logout"] = () => problem(502, "logout-failed");
    shell(<Me />);
    fireEvent.click(await screen.findByRole("button", { name: words["action.sign-out"] }));
  } else shell();
  await screen.findByText(row.title, undefined, { timeout: 3000 });
  expectLineUnder(screen.getByRole(role), row.body);
});

test("jit 1.10 contact-access: a failed remove access shows the contact under the flow's own words, and a share out of time under its row", async () => {
  routes[`DELETE ${VIEWERS}/${BOB}`] = () => problem(503, "authz-unavailable", true);
  const unshare = await sendPerson("unshare");
  await within(unshare).findByText(fill(shareWords["unshare.failed"], { person: "Bob Test" }));
  expectLineUnder(within(unshare).getByRole("alert"), fill(shareWords["unshare.failed"], { person: "Bob Test" }));
  cleanup();
  queryClient.clear();

  routes[`POST ${VIEWERS}`] = () => problem(504, "deadline-exceeded");
  const share = await sendPerson("share");
  await within(share).findByText(catalogue["deadline-exceeded"]!.title);
  expectLineUnder(within(share).getByRole("alert"), catalogue["deadline-exceeded"]!.body);
});

test("jit 1.10 contact-not-offered: with a contact set, a refused share and a changed example still show no contact", async () => {
  routes[`POST ${VIEWERS}`] = () => problem(403, "forbidden");
  const refused = await sendPerson("share");
  await within(refused).findByText(catalogue["forbidden"]!.title);
  expect(document.body.textContent).not.toContain("Need help?");
  cleanup();
  queryClient.clear();

  routes[`POST ${VIEWERS}`] = () => problem(412, "precondition-failed");
  const changed = await sendPerson("share");
  await within(changed).findByText(conflictWords["conflict.heading"]);
  expect(document.body.textContent).not.toContain("Need help?");
});
