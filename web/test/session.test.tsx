// @vitest-environment happy-dom
import { QueryClientProvider, useMutation, useQuery, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useExample } from "../src/api";
import { createQueryClient } from "../src/api/retry";
import { CreateDialog } from "../src/examples/create-dialog";
import { ExamplePage } from "../src/examples/example-page";
import { ExamplesPage } from "../src/examples/examples-page";
import { RenameDialog } from "../src/examples/rename";
import type { Etag } from "../src/api";
import { catalogue } from "../src/messages/catalogue";
import { words } from "../src/messages/words";
import { Me } from "../src/routes/me";
import { navigation, onApiError, resetForTests, SIGN_IN_MARKER } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";

// OP-433: who am I, the 401 rule, drafts across sign-in, sign-out and Profile,
// through the real query client (with the 401 rule as main.tsx registers it)
// and a fake fetch for /auth/me, /auth/logout and /api.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select: (l: { pathname: string }) => string }) => select({ pathname: location.pathname }),
  Outlet: () => null,
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const ALICE = { personId: "8baad7d9-1b2c-4d3e-8f40-5a6b7c8d9e0f", name: "Alice Test", email: "test-dev@example.test", organisation: "Development" };
const ID = "019b3a1e-0000-7000-8000-000000000001";

type Route = (request: Request) => Response | Promise<Response>;
let routes: Record<string, Route>;
let requests: Request[];
let inits: (RequestInit | undefined)[];
let assign: ReturnType<typeof vi.fn<(url: string) => void>>;
let queryClient: QueryClient;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string, retryable = false) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  resetForTests();
  history.replaceState(null, "", "/");
  requests = [];
  inits = [];
  routes = { "GET /auth/me": () => json(200, ALICE) };
  assign = vi.fn<(url: string) => void>();
  navigation.assign = assign;
  queryClient = createQueryClient({ retryDelay: () => 0, onError: onApiError });
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    requests.push(request);
    inits.push(init);
    const route = routes[`${request.method} ${new URL(request.url).pathname}`];
    if (!route) throw new Error(`fake fetch: no route for ${request.method} ${request.url}`);
    return route(request);
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
const shell = (page: ReactNode = <p>the page</p>) => wrap(<ShellLayout>{page}</ShellLayout>);
const loginUrl = () => new URL(assign.mock.calls[0]![0] as string, location.origin);

test("U1 /auth/me 200: the shell shows the organisation and the name; the call sends the CSRF header, no-store", async () => {
  shell();
  expect(await screen.findByText("the page")).toBeTruthy();
  expect(screen.getByTestId("org-name").textContent).toBe("Development");
  expect(screen.getByTestId("person-name").textContent).toBe("Alice Test");
  const at = requests.findIndex((r) => r.url.endsWith("/auth/me"));
  expect(requests[at]!.headers.get("x-setpiece-csrf")).toBe("1");
  expect(inits[at]).toMatchObject({ cache: "no-store", credentials: "same-origin" });
});

test("loading: the shell frame with no name, no organisation and no page", async () => {
  let answer!: (r: Response) => void;
  routes["GET /auth/me"] = () => new Promise((resolve) => (answer = resolve));
  shell();
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(screen.queryByText("the page")).toBeNull();
  expect(screen.queryByTestId("person-name")).toBeNull();
  expect(screen.queryByTestId("org-name")).toBeNull();
  answer(json(200, ALICE));
  expect(await screen.findByText("the page")).toBeTruthy();
});

test("OP-458 the skip link comes first and moves focus to main; the sidebar is a navigation landmark", async () => {
  shell();
  await screen.findByText("the page");
  const skip = screen.getByRole("link", { name: words["shell.skip"] });
  const focusable = document.querySelectorAll("a[href], button:not([tabindex='-1'])");
  expect(focusable[0]).toBe(skip);
  fireEvent.click(skip);
  expect(document.activeElement).toBe(screen.getByRole("main"));
  expect(location.hash).toBe("");
  expect(screen.getByRole("navigation").contains(screen.getByTestId("org-name"))).toBe(true);
  expect(screen.getByRole("navigation").contains(screen.getByTestId("build-stamp"))).toBe(true);
});

test("U10 null organisation and name: no organisation shown, the person menu is labelled with the email", async () => {
  routes["GET /auth/me"] = () => json(200, { ...ALICE, name: null, organisation: null });
  routes["GET /api/v1/examples"] = () => json(200, []);
  shell();
  await screen.findByText("the page");
  expect(screen.queryByTestId("org-name")).toBeNull();
  expect(screen.getByTestId("person-name").textContent).toBe(ALICE.email);
});

test("U10 null name and email: the person menu says Your account", async () => {
  routes["GET /auth/me"] = () => json(200, { ...ALICE, name: null, email: null });
  shell();
  await screen.findByText("the page");
  expect(screen.getByTestId("person-name").textContent).toBe(words["shell.account"]);
});

test("signed out: /auth/me 401 sends the browser to sign in with the current path, and shows the unauthenticated row", async () => {
  history.replaceState(null, "", "/examples");
  routes["GET /auth/me"] = () => problem(401, "unauthenticated");
  shell();
  expect(await screen.findByText(catalogue["unauthenticated"]!.title)).toBeTruthy();
  expect(screen.queryByText("the page")).toBeNull();
  expect(assign).toHaveBeenCalledTimes(1);
  expect(loginUrl().pathname).toBe("/auth/login");
  expect(loginUrl().searchParams.get("return_to")).toBe("/examples");
});

test("U2 a 401 from two queries and a mutation at once on /examples/abc: one navigation", async () => {
  history.replaceState(null, "", "/examples/abc");
  routes["GET /auth/me"] = () => problem(401, "unauthenticated");
  routes[`GET /api/v1/examples/${ID}`] = () => problem(401, "unauthenticated");
  routes["POST /api/v1/examples"] = () => problem(401, "unauthenticated");
  function Three() {
    useQuery({ queryKey: ["me-again"], queryFn: () => queryClient.fetchQuery({ queryKey: ["auth", "me"], queryFn: () => Promise.reject(new Error("unused")) }) });
    useExample(ID);
    const create = useMutation({
      mutationFn: async () => {
        const { api, call } = await import("../src/api/client");
        return call(() => api.POST("/v1/examples", { body: { name: "x" }, headers: { "idempotency-key": "k".repeat(16) } }));
      },
    });
    return <button onClick={() => create.mutate()}>go</button>;
  }
  wrap(
    <>
      <ShellLayout>
        <p>the page</p>
      </ShellLayout>
      <Three />
    </>,
  );
  fireEvent.click(screen.getByText("go"));
  await waitFor(() => expect(requests.filter((r) => r.url.includes("/api/")).length).toBe(2));
  await waitFor(() => expect(assign).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 20));
  expect(assign).toHaveBeenCalledTimes(1);
  expect(loginUrl().pathname).toBe("/auth/login");
  expect(loginUrl().searchParams.get("return_to")).toBe("/examples/abc");
});

test("U3 the return path keeps its query string", async () => {
  history.replaceState(null, "", "/examples?x=1&y=a%20b");
  routes["GET /auth/me"] = () => problem(401, "unauthenticated");
  shell();
  await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  expect(loginUrl().searchParams.get("return_to")).toBe("/examples?x=1&y=a%20b");
});

test.each([
  [403, "forbidden"],
  [404, "not-found"],
  [503, "unavailable"],
])("U4 a %i from a hook never leads to sign-in", async (status, code) => {
  routes[`GET /api/v1/examples/${ID}`] = () => problem(status, code);
  function Read() {
    const example = useExample(ID);
    return <p>{example.isError ? "failed" : "waiting"}</p>;
  }
  wrap(<Read />);
  expect(await screen.findByText("failed", undefined, { timeout: 3000 })).toBeTruthy();
  expect(assign).not.toHaveBeenCalled();
});

test("U5 a 401 within 30 s of the last redirect stops: sign-in-stalled, and Sign in again redirects once", async () => {
  sessionStorage.setItem(SIGN_IN_MARKER, String(Date.now() - 10_000));
  routes["GET /auth/me"] = () => problem(401, "unauthenticated");
  shell();
  expect(await screen.findByText(catalogue["sign-in-stalled"]!.title)).toBeTruthy();
  expect(assign).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: words["action.sign-in-again"] }));
  expect(assign).toHaveBeenCalledTimes(1);
  expect(Date.now() - Number(sessionStorage.getItem(SIGN_IN_MARKER))).toBeLessThan(1000);
});

test("U6 a 401 40 s after the last redirect redirects again", async () => {
  sessionStorage.setItem(SIGN_IN_MARKER, String(Date.now() - 40_000));
  routes["GET /auth/me"] = () => problem(401, "unauthenticated");
  shell();
  await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
});

test("U7 /auth/me 200 but /api 401 within 30 s of the last redirect: stalled, not a loop", async () => {
  sessionStorage.setItem(SIGN_IN_MARKER, String(Date.now() - 5_000));
  routes[`GET /api/v1/examples/${ID}`] = () => problem(401, "unauthenticated");
  function Read() {
    useExample(ID);
    return <p>the page</p>;
  }
  shell(<Read />);
  expect(await screen.findByText(catalogue["sign-in-stalled"]!.title)).toBeTruthy();
  expect(assign).not.toHaveBeenCalled();
});

test("U9 /auth/me 503: the catalogue row, and Try again asks once more", async () => {
  let calls = 0;
  routes["GET /auth/me"] = () => (++calls <= 4 ? problem(503, "unavailable", true) : json(200, ALICE));
  shell();
  expect(await screen.findByText(catalogue["unavailable"]!.title, undefined, { timeout: 3000 })).toBeTruthy();
  expect(assign).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: words["action.retry"] }));
  expect(await screen.findByText("the page")).toBeTruthy();
});

test("U8 rename draft: typed name survives a sign-in round trip with its ETag, and Cancel forgets it", async () => {
  const example = { id: ID, name: "Old", version: 3, access: { change: true, share: true } };
  const etag = '"3"' as Etag;
  const first = wrap(<RenameDialog example={example} etag={etag} />);
  fireEvent.click(screen.getByRole("button", { name: words["action.rename"] }));
  fireEvent.change(screen.getByLabelText(words["field.name"]), { target: { value: "New name" } });
  first.unmount(); // the browser leaves for sign-in and comes back

  const second = wrap(<RenameDialog example={{ ...example, version: 4 }} etag={'"4"' as Etag} />);
  const field = (await screen.findByLabelText(words["field.name"])) as HTMLInputElement;
  expect(field.value).toBe("New name");
  // The save still carries the ETag the name was typed against (AF-20).
  routes[`PATCH /api/v1/examples/${ID}`] = () => json(200, { ...example, name: "New name", version: 4 }, { etag: '"4"' });
  fireEvent.click(screen.getByRole("button", { name: words["action.save"] }));
  await waitFor(() => expect(requests.some((r) => r.method === "PATCH")).toBe(true));
  expect(requests.find((r) => r.method === "PATCH")!.headers.get("if-match")).toBe('"3"');
  await waitFor(() => expect(sessionStorage.getItem(`alpha.draft:rename:${ID}`)).toBeNull());
  second.unmount();

  wrap(<RenameDialog example={example} etag={etag} />);
  fireEvent.click(screen.getByRole("button", { name: words["action.rename"] }));
  fireEvent.change(screen.getByLabelText(words["field.name"]), { target: { value: "Abandoned" } });
  fireEvent.click(screen.getByRole("button", { name: words["action.cancel"] }));
  expect(sessionStorage.getItem(`alpha.draft:rename:${ID}`)).toBeNull();
});

test("create draft: the dialog opens again with the typed name after a round trip", async () => {
  const first = wrap(<CreateDialog />);
  fireEvent.click(screen.getByRole("button", { name: words["action.create"] }));
  fireEvent.change(screen.getByLabelText(words["field.name"]), { target: { value: "Half typed" } });
  first.unmount();
  wrap(<CreateDialog />);
  expect(((await screen.findByLabelText(words["field.name"])) as HTMLInputElement).value).toBe("Half typed");
});

const NO_ORG = { ...ALICE, organisation: null };

test("1.8 no organisation, on a page that makes no call: one list read, then the page in place of the shell", async () => {
  routes["GET /auth/me"] = () => json(200, NO_ORG);
  routes["GET /api/v1/examples"] = () => problem(403, "no-organization");
  const page = vi.fn(() => <p>the page</p>);
  const Page = page;
  shell(<Page />);
  const row = catalogue["no-organization"]!;
  expect(await screen.findByRole("heading", { level: 1, name: row.title })).toBeTruthy();
  expect(screen.getByText(row.body)).toBeTruthy();
  expect(screen.getByText("Code: no-organization", { exact: false })).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(page).not.toHaveBeenCalled();
  expect(requests.filter((r) => r.url.endsWith("/api/v1/examples"))).toHaveLength(1);
  expect(assign).not.toHaveBeenCalled();
});

test("1.8 no-organization on a read of one example, with an organisation in /auth/me: the page, not Example not available", async () => {
  routes[`GET /api/v1/examples/${ID}`] = () => problem(403, "no-organization");
  shell(<ExamplePage id={ID} />);
  expect(await screen.findByRole("heading", { level: 1, name: catalogue["no-organization"]!.title })).toBeTruthy();
  expect(screen.queryByText(catalogue["not-found-or-no-access"]!.title)).toBeNull();
});

test("1.8 no-organization on a change: the page", async () => {
  routes["POST /api/v1/examples"] = () => problem(403, "no-organization");
  shell(<CreateDialog />);
  fireEvent.click(await screen.findByRole("button", { name: words["action.create"] }));
  const field = screen.getByLabelText(words["field.name"]);
  fireEvent.change(field, { target: { value: "x" } });
  fireEvent.submit(field.closest("form")!);
  expect(await screen.findByRole("heading", { level: 1, name: catalogue["no-organization"]!.title })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("1.8 no organisation in /auth/me but the list answers something else: the shell as usual", async () => {
  routes["GET /auth/me"] = () => json(200, NO_ORG);
  routes["GET /api/v1/examples"] = () => problem(403, "forbidden");
  shell();
  expect(await screen.findByText("the page")).toBeTruthy();
  expect(screen.queryByText(catalogue["no-organization"]!.title)).toBeNull();
});

const listReads = () => requests.filter((r) => r.url.endsWith("/api/v1/examples")).length;
const later = () => new Promise((resolve) => setTimeout(resolve, 100));

test.each([
  ["an organisation", ALICE, 1],
  ["no organisation", NO_ORG, 2],
])("1.8 the Examples page in the shell, %s: a refused list settles on You can't do this", async (_, me, reads) => {
  routes["GET /auth/me"] = () => json(200, me);
  routes["GET /api/v1/examples"] = async () => (await new Promise((resolve) => setTimeout(resolve, 10)), problem(403, "forbidden"));
  shell(<ExamplesPage />);
  await screen.findByText(catalogue["forbidden"]!.title);
  await later();
  expect(screen.getByText(catalogue["forbidden"]!.title)).toBeTruthy();
  expect(listReads()).toBe(reads);
});

test("1.8 the Examples page in the shell, an organisation: one read, the loading state shows, the heading stays mounted", async () => {
  let answer!: (r: Response) => void;
  routes["GET /api/v1/examples"] = () => new Promise((resolve) => (answer = resolve));
  shell(<ExamplesPage />);
  const heading = await screen.findByRole("heading", { level: 1, name: words["examples.heading"] });
  await waitFor(() => expect(answer).toBeTypeOf("function"));
  expect(screen.getByRole("status", { name: words["examples.loading"] })).toBeTruthy();
  answer(json(200, []));
  await screen.findByText(words["examples.empty.title"]);
  await later();
  expect(screen.getByRole("heading", { level: 1 })).toBe(heading);
  expect(listReads()).toBe(1);
});

test("1.8 with an organisation, no extra call is made but the menu's, whether the person is an admin (plan 3.8)", async () => {
  shell();
  await screen.findByText("the page");
  expect(requests.filter((r) => r.url.includes("/api/")).map((r) => new URL(r.url).pathname)).toEqual(["/api/v1/people/me"]);
});

test("1.8 Sign out from the page: a refused one shows its row, the next lands on /signed-out", async () => {
  routes["GET /auth/me"] = () => json(200, NO_ORG);
  routes["GET /api/v1/examples"] = () => problem(403, "no-organization");
  routes["POST /auth/logout"] = () => problem(502, "logout-failed");
  shell();
  const signOut = await screen.findByRole("button", { name: words["action.sign-out"] });
  fireEvent.click(signOut);
  expect(await screen.findByText(catalogue["logout-failed"]!.title)).toBeTruthy();
  expect(assign).not.toHaveBeenCalled();
  routes["POST /auth/logout"] = () => new Response(null, { status: 204 });
  fireEvent.click(signOut);
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/signed-out"));
});

async function openPersonMenu() {
  const trigger = await screen.findByTestId("person-name");
  fireEvent.pointerDown(trigger.closest("button")!, { button: 0, ctrlKey: false, pointerType: "mouse" });
  return screen.findByRole("menuitem", { name: words["action.sign-out"] });
}

test("U11 Sign out from the menu: one POST with the CSRF header, drafts and marker gone, then /signed-out", async () => {
  let release!: () => void;
  routes["POST /auth/logout"] = () => new Promise((resolve) => (release = () => resolve(new Response(null, { status: 204 }))));
  sessionStorage.setItem("alpha.draft:rename:x", '{"name":"secret typing"}');
  sessionStorage.setItem(SIGN_IN_MARKER, "1");
  shell();
  await screen.findByText("the page");
  fireEvent.click(await openPersonMenu());
  await waitFor(() => expect(requests.filter((r) => r.method === "POST")).toHaveLength(1));
  // While it runs, Sign out is disabled, so a second press sends nothing (AF-25).
  const again = await openPersonMenu();
  expect(again.hasAttribute("data-disabled")).toBe(true);
  fireEvent.click(again);
  release();
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/signed-out"));
  const posts = requests.filter((r) => r.method === "POST");
  expect(posts).toHaveLength(1);
  expect(posts[0]!.url).toBe(`${location.origin}/auth/logout`);
  expect(posts[0]!.headers.get("x-setpiece-csrf")).toBe("1");
  expect(sessionStorage.length).toBe(0);
});

test("sign out when the session had already gone (401) still lands on /signed-out, not on sign-in", async () => {
  routes["POST /auth/logout"] = () => problem(401, "unauthenticated");
  wrap(<Me />);
  await queryClient.fetchQuery({ queryKey: ["auth", "me"], queryFn: () => ALICE });
  fireEvent.click(await screen.findByRole("button", { name: words["action.sign-out"] }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/signed-out"));
  expect(assign).toHaveBeenCalledTimes(1);
});

test("a refused sign-out (502 logout-failed) shows its catalogue row in the shell and stays", async () => {
  routes["POST /auth/logout"] = () => problem(502, "logout-failed");
  shell(<Me />);
  fireEvent.click(await screen.findByRole("button", { name: words["action.sign-out"] }));
  expect(await screen.findByText(catalogue["logout-failed"]!.title)).toBeTruthy();
  expect(assign).not.toHaveBeenCalled();
});

test("U12 Profile: name, email, the person id as given; Copy puts it on the clipboard", async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  shell(<Me />);
  expect(await screen.findByRole("heading", { name: words["me.heading"] })).toBeTruthy();
  expect(screen.getByText(ALICE.email)).toBeTruthy();
  expect(screen.getAllByText("Alice Test").length).toBeGreaterThan(0);
  expect(screen.getByTestId("person-id").textContent).toBe(ALICE.personId);
  fireEvent.click(screen.getByTestId("copy-person-id"));
  await waitFor(() => expect(screen.getByTestId("copy-status").textContent).toBe(words["me.copied"]));
  expect(writeText).toHaveBeenCalledWith(ALICE.personId);
});

test("U12 Profile: a refused clipboard says how to copy by hand; null name and email lines are left out", async () => {
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: () => Promise.reject(new Error("denied")) } });
  routes["GET /auth/me"] = () => json(200, { ...ALICE, name: null, email: null });
  shell(<Me />);
  await screen.findByTestId("person-id");
  expect(screen.queryByText(words["me.name"])).toBeNull();
  expect(screen.queryByText(words["me.email"])).toBeNull();
  fireEvent.click(screen.getByTestId("copy-person-id"));
  await waitFor(() => expect(screen.getByTestId("copy-status").textContent).toBe(words["me.copy-failed"]));
});

test("U13 nothing but drafts and the marker in storage, and no token-shaped value", async () => {
  routes[`PATCH /api/v1/examples/${ID}`] = () => problem(401, "unauthenticated");
  shell(<RenameDialog example={{ id: ID, name: "Old", version: 1, access: { change: true, share: true } }} etag={'"1"' as Etag} />);
  fireEvent.click(await screen.findByRole("button", { name: words["action.rename"] }));
  fireEvent.change(screen.getByLabelText(words["field.name"]), { target: { value: "Typed" } });
  fireEvent.click(screen.getByRole("button", { name: words["action.save"] }));
  await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  await act(() => Promise.resolve());
  expect(localStorage.length).toBe(0);
  const keys = Object.keys(sessionStorage);
  expect(keys.sort()).toEqual([`alpha.draft:rename:${ID}`, SIGN_IN_MARKER].sort());
  for (const key of keys) expect(sessionStorage.getItem(key)).not.toMatch(/eyJ|token/i);
});
