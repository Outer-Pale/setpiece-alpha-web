// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplesPage } from "../src/examples/examples-page";
import { catalogue } from "../src/messages/catalogue";
import { fill, words } from "../src/messages/words";
import { navigation, onApiError, resetForTests, SIGN_IN_MARKER } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";

// Independent tests for plan 1.8 (jit): the paths session.test.tsx does not
// reach. Same harness: the real query client with the session's rules as
// main.tsx registers them, and a fake fetch.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select: (l: { pathname: string }) => string }) => select({ pathname: location.pathname }),
  Outlet: () => null,
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const NO_ORG = { personId: "8baad7d9-1b2c-4d3e-8f40-5a6b7c8d9e0f", name: "Alice Test", email: "test-dev@example.test", organisation: null };
const LIST = "GET /api/v1/examples";

type Route = () => Response | Promise<Response>;
let routes: Record<string, Route>;
let requests: Request[];
let assign: ReturnType<typeof vi.fn<(url: string) => void>>;
let queryClient: QueryClient;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable: false, ...extra }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  resetForTests();
  history.replaceState(null, "", "/");
  requests = [];
  routes = { "GET /auth/me": () => json(200, NO_ORG) };
  assign = vi.fn<(url: string) => void>();
  navigation.assign = assign;
  // Not 0: a retry must not finish before the page has rendered.
  queryClient = createQueryClient({ retryDelay: () => 20, onError: onApiError });
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    requests.push(request);
    const route = routes[`${request.method} ${new URL(request.url).pathname}`];
    if (!route) throw new Error(`fake fetch: no route for ${request.method} ${request.url}`);
    return route();
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const shell = (page: ReactNode = <p>the page</p>) =>
  render(
    <QueryClientProvider client={queryClient}>
      <ShellLayout>{page}</ShellLayout>
    </QueryClientProvider>,
  );
const listReads = () => requests.filter((r) => r.method === "GET" && new URL(r.url).pathname === "/api/v1/examples").length;
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const notSetUp = () => screen.findByRole("heading", { level: 1, name: catalogue["no-organization"]!.title });

test("jit 1.8 refused-list: no organisation, on Examples with the list refused as forbidden, the row stays and the list is not read over and over", async () => {
  routes[LIST] = () => problem(403, "forbidden");
  shell(<ExamplesPage />);
  await waitFor(() => expect(listReads()).toBeGreaterThan(0));
  await settle();
  // The check on load, and at most one read by the page itself.
  expect(listReads()).toBeLessThanOrEqual(2);
  expect(screen.getByText(catalogue["forbidden"]!.title)).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1, name: words["examples.heading"] })).toBeTruthy();
});

test("jit 1.8 try-again-keeps-page: no organisation and no connection, Try again keeps the page and what was typed on it", async () => {
  routes[LIST] = () => {
    throw new TypeError("Failed to fetch");
  };
  shell(
    <>
      <ExamplesPage />
      <input aria-label="typed" />
    </>,
  );
  const noConnection = catalogue["no-connection"]!.title;
  await waitFor(() => expect(within(screen.getByRole("alert")).getByText(noConnection)).toBeTruthy(), { timeout: 3000 });
  fireEvent.change(screen.getByLabelText("typed"), { target: { value: "Half typed" } });

  const before = listReads();
  let answer!: (response: Response) => void;
  routes[LIST] = () => new Promise((resolve) => (answer = resolve));
  fireEvent.click(within(screen.getByRole("status", { name: noConnection })).getByRole("button", { name: words["action.retry"] }));
  await waitFor(() => expect(listReads()).toBeGreaterThan(before));
  await settle(50);
  expect((screen.queryByLabelText("typed") as HTMLInputElement | null)?.value).toBe("Half typed");

  answer(json(200, []));
  expect(await screen.findByText(words["examples.empty.title"])).toBeTruthy();
  expect((screen.getByLabelText("typed") as HTMLInputElement).value).toBe("Half typed");
});

test("jit 1.8 underscore-code: no_organization is read as no-organization, as for every catalogue row, and gives the page with Sign out", async () => {
  routes[LIST] = () => problem(403, "no_organization");
  shell(<ExamplesPage />);
  expect(await notSetUp()).toBeTruthy();
  expect(screen.getByRole("button", { name: words["action.sign-out"] })).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("jit 1.8 answer-after-retry: the first try finds the API unavailable and the next says no-organization, so the page still replaces the shell", async () => {
  routes[LIST] = () => (listReads() === 1 ? problem(503, "unavailable", { retryable: true }) : problem(403, "no-organization"));
  shell();
  expect(await notSetUp()).toBeTruthy();
  expect(screen.queryByText("the page")).toBeNull();
  await settle(100);
  expect(listReads()).toBe(2);
});

test("jit 1.8 check-401: a 401 on the check just after signing in shows Sign-in stalled, not a loop, a blank page or the account page", async () => {
  sessionStorage.setItem(SIGN_IN_MARKER, String(Date.now()));
  routes[LIST] = () => problem(401, "unauthenticated");
  shell();
  expect(await screen.findByText(catalogue["sign-in-stalled"]!.title)).toBeTruthy();
  expect(screen.getByRole("button", { name: words["action.sign-in-again"] })).toBeTruthy();
  expect(screen.queryByText(catalogue["no-organization"]!.title)).toBeNull();
  expect(assign).not.toHaveBeenCalled();
});

test("jit 1.8 details: the page names the document and shows code and instance, never detail", async () => {
  routes[LIST] = () => problem(403, "no-organization", { instance: "/requests/abc-123", detail: "token has no organization claim" });
  shell();
  const { title } = catalogue["no-organization"]!;
  expect(await notSetUp()).toBeTruthy();
  expect(screen.getByText(fill(words["details.code"], { code: "no-organization" }))).toBeTruthy();
  expect(screen.getByText(fill(words["details.instance"], { instance: "/requests/abc-123" }), { exact: false })).toBeTruthy();
  expect(document.body.textContent).not.toContain("token has no organization claim");
  expect(document.title).toBe(fill(words["page.title"], { page: title }));
});

test("jit 1.8 sign-out-lapsed: Sign out from the page when the session had already gone clears drafts and lands on /signed-out, not on sign-in", async () => {
  routes[LIST] = () => problem(403, "no-organization");
  routes["POST /auth/logout"] = () => problem(401, "unauthenticated");
  shell();
  await notSetUp();
  sessionStorage.setItem("alpha.draft:rename:x", '{"name":"secret typing"}');
  fireEvent.click(screen.getByRole("button", { name: words["action.sign-out"] }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/signed-out"));
  expect(assign).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem("alpha.draft:rename:x")).toBeNull();
  const posts = requests.filter((r) => r.method === "POST");
  expect(posts).toHaveLength(1);
  expect(posts[0]!.headers.get("x-setpiece-csrf")).toBe("1");
});
