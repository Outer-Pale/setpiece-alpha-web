// @vitest-environment happy-dom
import { QueryClientProvider, useQuery, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Etag } from "../src/api";
import { call, api } from "../src/api/client";
import { createQueryClient } from "../src/api/retry";
import { CreateDialog } from "../src/examples/create-dialog";
import { RenameDialog } from "../src/examples/rename";
import { catalogue } from "../src/messages/catalogue";
import { words } from "../src/messages/words";
import { Me } from "../src/routes/me";
import { navigation, onApiError, resetForTests } from "../src/session/sign-in";
import { ShellLayout } from "../src/shell/shell-layout";

// Independent tests for OP-433 (jit): the paths the author's session.test.tsx
// does not reach. Same harness: the real query client with the 401 rule as
// main.tsx registers it, and a fake fetch.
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
const OTHER = "019b3a1e-0000-7000-8000-000000000002";

type Route = (request: Request) => Response | Promise<Response>;
let routes: Record<string, Route>;
let requests: Request[];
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
  routes = { "GET /auth/me": () => json(200, ALICE) };
  assign = vi.fn<(url: string) => void>();
  navigation.assign = assign;
  queryClient = createQueryClient({ retryDelay: () => 0, onError: onApiError });
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(new URL(typeof input === "string" ? input : input.url, location.origin), typeof input === "string" ? init : input);
    requests.push(request);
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
const meCalls = () => requests.filter((r) => new URL(r.url).pathname === "/auth/me").length;
const settle = () => new Promise((r) => setTimeout(r, 30));

test("jit me-once: /auth/me is asked once per page load, not again on a new page or when the tab regains focus", async () => {
  const first = shell();
  await screen.findByText("the page");
  first.unmount(); // moving to another page remounts the shell
  shell(<p>another page</p>);
  await screen.findByText("another page");
  window.dispatchEvent(new Event("focus"));
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("online"));
  await settle();
  expect(meCalls()).toBe(1);
});

test("jit me-403: a 403 from /auth/me is asked once, shows its catalogue row, and never leads to sign-in (AF-24)", async () => {
  routes["GET /auth/me"] = () => problem(403, "forbidden");
  shell();
  expect(await screen.findByText(catalogue["forbidden"]!.title, undefined, { timeout: 3000 })).toBeTruthy();
  await settle();
  expect(meCalls()).toBe(1);
  expect(screen.queryByText("the page")).toBeNull();
  expect(assign).not.toHaveBeenCalled();
});

test("jit me-unreachable: no answer from /auth/me shows no-connection with Try again, and does not send to sign-in", async () => {
  routes["GET /auth/me"] = () => {
    throw new TypeError("Failed to fetch");
  };
  shell();
  // The page's row; the shell's offline indicator (OP-435) shows the same title with its own Try again.
  const row = await screen.findByRole("alert", undefined, { timeout: 3000 });
  expect(within(row).getByText(catalogue["no-connection"]!.title)).toBeTruthy();
  expect(within(row).getByRole("button", { name: words["action.retry"] })).toBeTruthy();
  expect(screen.queryByText("the page")).toBeNull();
  expect(assign).not.toHaveBeenCalled();
});

test("jit plain-401: a 401 that is not a Problem (plain JSON, as Kong answers) still sends the browser to sign in once", async () => {
  history.replaceState(null, "", "/examples/abc");
  routes[`GET /api/v1/examples/${ID}`] = () => json(401, { message: "Unauthorized" });
  function Read() {
    const q = useQuery({
      queryKey: ["plain-401"],
      queryFn: () => call(() => api.GET("/v1/examples/{id}", { params: { path: { id: ID } } })),
    });
    return <p>{q.isError ? "failed" : "waiting"}</p>;
  }
  wrap(<Read />);
  await screen.findByText("failed", undefined, { timeout: 3000 });
  await settle();
  expect(assign).toHaveBeenCalledTimes(1);
  const url = new URL(assign.mock.calls[0]![0] as string, location.origin);
  expect(url.pathname).toBe("/auth/login");
  expect(url.searchParams.get("return_to")).toBe("/examples/abc");
});

test("jit create-draft-cleared: Cancel forgets the create draft, and a successful create does too", async () => {
  // Cancel
  const first = wrap(<CreateDialog />);
  fireEvent.click(screen.getByRole("button", { name: words["action.create"] }));
  fireEvent.change(screen.getByLabelText(words["field.name"]), { target: { value: "Abandoned" } });
  fireEvent.click(screen.getByRole("button", { name: words["action.cancel"] }));
  await waitFor(() => expect(Object.keys(sessionStorage).filter((k) => k.startsWith("alpha.draft:"))).toEqual([]));
  first.unmount();
  const second = wrap(<CreateDialog />);
  await settle();
  expect(screen.queryByLabelText(words["field.name"])).toBeNull(); // no dialog reopened
  fireEvent.click(screen.getByRole("button", { name: words["action.create"] }));
  expect(((await screen.findByLabelText(words["field.name"])) as HTMLInputElement).value).toBe("");
  second.unmount();
  cleanup();

  // Save
  routes["POST /api/v1/examples"] = async (request) => {
    const body = (await request.json()) as { name: string };
    return json(201, { id: OTHER, name: body.name, version: 1 }, { etag: '"1"' });
  };
  wrap(<CreateDialog />);
  fireEvent.click(screen.getByRole("button", { name: words["action.create"] }));
  const field = screen.getByLabelText(words["field.name"]) as HTMLInputElement;
  fireEvent.change(field, { target: { value: "Kept then saved" } });
  fireEvent.submit(field.closest("form")!);
  await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
  await waitFor(() => expect(Object.keys(sessionStorage).filter((k) => k.startsWith("alpha.draft:"))).toEqual([]));
  cleanup();
  wrap(<CreateDialog />);
  await settle();
  expect(screen.queryByLabelText(words["field.name"])).toBeNull();
});

test("jit rename-draft-per-example: a draft typed for one example does not open or fill another example's rename", async () => {
  const first = wrap(<RenameDialog example={{ id: ID, name: "First", version: 1, access: { change: true, share: true } }} etag={'"1"' as Etag} />);
  fireEvent.click(screen.getByRole("button", { name: words["action.rename"] }));
  fireEvent.change(screen.getByLabelText(words["field.name"]), { target: { value: "Typed for first" } });
  first.unmount();
  wrap(<RenameDialog example={{ id: OTHER, name: "Second", version: 7, access: { change: true, share: true } }} etag={'"7"' as Etag} />);
  await settle();
  expect(screen.queryByLabelText(words["field.name"])).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: words["action.rename"] }));
  expect(((await screen.findByLabelText(words["field.name"])) as HTMLInputElement).value).toBe("Second");
  expect(sessionStorage.getItem(`alpha.draft:rename:${ID}`)).not.toBeNull();
});

test("jit copy-no-clipboard: with no clipboard API (not a secure context) Copy says how to copy by hand", async () => {
  vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
  const errors: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.error);
    event.preventDefault();
  };
  window.addEventListener("error", onError);
  try {
    shell(<Me />);
    await screen.findByTestId("person-id");
    fireEvent.click(screen.getByTestId("copy-person-id"));
    await waitFor(() => expect(screen.getByTestId("copy-status").textContent).toBe(words["me.copy-failed"]));
    expect(screen.getByTestId("person-id").textContent).toBe(ALICE.personId);
  } finally {
    window.removeEventListener("error", onError);
  }
});

test("jit signout-unreachable: a sign-out that gets no answer shows no-connection in the shell and stays on the page", async () => {
  routes["POST /auth/logout"] = () => {
    throw new TypeError("Failed to fetch");
  };
  shell(<Me />);
  fireEvent.click(await screen.findByRole("button", { name: words["action.sign-out"] }));
  expect(await screen.findByText(catalogue["no-connection"]!.title, undefined, { timeout: 3000 })).toBeTruthy();
  await settle();
  expect(assign).not.toHaveBeenCalled();
  expect(screen.getByTestId("person-id").textContent).toBe(ALICE.personId);
});
