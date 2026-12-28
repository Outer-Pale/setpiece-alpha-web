// @vitest-environment happy-dom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { peopleWords as w } from "../src/messages/people-words";
import { personWords as p } from "../src/messages/person-words";
import { words } from "../src/messages/words";
import { PeoplePage } from "../src/organisation/people-page";
import { PersonPage } from "../src/organisation/person-page";
import { navigation, onApiError, resetForTests } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";

// Independent tests for plan 3.6 (jit): two-step sign-in needed, where it meets the page's other states. The ids are
// design/people-admin.md's.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select: (l: { pathname: string }) => string }) => select({ pathname: location.pathname }),
  Outlet: () => null,
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => <a href={to} {...rest}>{children}</a>,
}));

const ALICE = { id: "0a5c1f2e-1111-4a11-8a11-000000000001", name: "Alice Example", email: "alice@example.test", status: "active", admin: true };
const BOB = { id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", name: "Bob Example", email: "bob@example.test", status: "active", admin: true };
const MEMBERS = "/api/v1/people/members";
const INVITES = "/api/v1/people/invites";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable: false }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

let seen: string[];
/** Answers given in place of the service's own, by "METHOD path", every time. */
let instead: Record<string, () => Response | Promise<Response>>;

function service(call: string): Response {
  if (call === "GET /auth/me") return json(200, { personId: ALICE.id, name: ALICE.name, email: ALICE.email, organisation: "Development" });
  if (call === "GET /api/v1/people/me") return json(200, { admin: true });
  if (call === `GET ${MEMBERS}`) return json(200, { items: [ALICE, BOB] });
  if (call === `GET ${MEMBERS}/${ALICE.id}`) return json(200, ALICE);
  if (call === `GET ${INVITES}`) return json(200, { items: [] });
  throw new Error(`no route for ${call}`);
}

beforeEach(() => {
  sessionStorage.clear();
  resetForTests();
  history.replaceState(null, "", "/organisation/people");
  document.head.innerHTML = "";
  navigation.assign = vi.fn();
  seen = [];
  instead = {};
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    const call = `${request.method} ${new URL(request.url).pathname}`;
    seen.push(call);
    return (instead[call] ?? (() => service(call)))();
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = (page: ReactNode) =>
  render(<QueryClientProvider client={createQueryClient({ retryDelay: () => 0, onError: onApiError })}>{page}</QueryClientProvider>);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

test.each([
  ["people", MEMBERS, INVITES],
  ["invites", INVITES, MEMBERS],
])("jit forbidden-wins: when %s asks for two steps and the other list then says not an admin, O2 takes the page", async (_name, first, second) => {
  // Back from two-step sign-in, so the page is at O4 when the refusal lands.
  history.replaceState(null, "", "/organisation/people#two-step");
  let letGo = () => {};
  instead[`GET ${first}`] = () => problem(403, "two-step-needed");
  instead[`GET ${second}`] = () => new Promise<Response>((resolve) => (letGo = () => resolve(problem(403, "forbidden"))));
  open(<ShellLayout><PeoplePage /></ShellLayout>);
  await screen.findByRole("heading", { level: 1, name: w["two-step.stalled.title"] });

  letGo();
  await screen.findByRole("heading", { level: 1, name: w["org.refused.title"] });
  expect(screen.queryByText(w["two-step.stalled.title"])).toBeNull();
  expect(screen.queryByRole("button", { name: w["two-step.submit"] })).toBeNull();
  fireEvent.pointerDown(screen.getByTestId("person-name").closest("button")!, { button: 0, ctrlKey: false });
  await screen.findByRole("menuitem", { name: words["menu.profile"] });
  await waitFor(() => expect(screen.queryByRole("menuitem", { name: w["org.menu"] })).toBeNull());
});

test("jit invite-draft: an invite refused for want of two steps leaves a page that can be used, and is still typed in after signing in", async () => {
  const typed = [
    [w["invite.first"], "Zoe"],
    [w["invite.last"], "Last"],
    [w["invite.email"], "zoe@example.test"],
  ] as const;
  instead[`POST ${INVITES}`] = () => problem(403, "two-step-needed");
  const page = open(<PeoplePage />);
  await screen.findByText(BOB.name);
  press(w["invite.open"]);
  const dialog = within(screen.getByRole("dialog"));
  for (const [label, value] of typed) fireEvent.change(dialog.getByLabelText(label), { target: { value } });
  fireEvent.click(dialog.getByRole("button", { name: w["invite.submit"] }));

  // By role, so it fails if the dialog that went left the page hidden from a screen reader.
  await screen.findByRole("heading", { level: 1, name: w["two-step.title"] });
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(document.body.style.pointerEvents).not.toBe("none"));
  expect(seen.filter((call) => call === `POST ${INVITES}`)).toHaveLength(1);
  press(w["two-step.submit"]);
  const to = new URL(vi.mocked(navigation.assign).mock.calls[0]![0], location.origin);

  // The browser comes back to a new page, signed in with two steps.
  page.unmount();
  resetForTests();
  history.replaceState(null, "", to.searchParams.get("return_to"));
  instead = {};
  open(<PeoplePage />);
  const again = within(await screen.findByRole("dialog"));
  for (const [label, value] of typed) expect((again.getByLabelText(label) as HTMLInputElement).value).toBe(value);
  expect(screen.queryByText(w["two-step.stalled.title"])).toBeNull();
});

test("jit self-deactivate: deactivating yourself, refused for want of two steps, asks for them and doesn't sign you out", async () => {
  history.replaceState(null, "", `/organisation/people/${ALICE.id}`);
  const deactivate = `POST ${MEMBERS}/${ALICE.id}/deactivate`;
  instead[deactivate] = () => problem(403, "two-step-needed");
  open(<PersonPage id={ALICE.id} />);
  fireEvent.click(await screen.findByRole("button", { name: p["deactivate.open"] }));
  fireEvent.click(within(screen.getByRole("group")).getByRole("button", { name: p["deactivate.submit"] }));

  await screen.findByRole("heading", { level: 1, name: w["two-step.title"] });
  expect(screen.queryByText(w["org.refused.title"])).toBeNull();
  expect(seen.filter((call) => call === deactivate)).toHaveLength(1);
  expect(seen.filter((call) => call.endsWith("/auth/logout"))).toEqual([]);
  expect(navigation.assign).not.toHaveBeenCalled();
});
