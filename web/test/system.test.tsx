// @vitest-environment happy-dom
import { QueryClientProvider, useQuery, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError, toApiError } from "../src/api/problem";
import { createQueryClient } from "../src/api/retry";
import { ProblemState } from "../src/examples/problem-state";
import { catalogue } from "../src/messages/catalogue";
import { fill, words } from "../src/messages/words";
import { NotFound } from "../src/routes/not-found";
import { AppError } from "../src/system/app-error";
import { OfflineIndicator } from "../src/system/offline";

// Every system state (OP-435; design/screens.md, System states and Shell
// Offline; design/message-catalogue.md): one row per code or status, Retry only
// when it can work, Retry-After respected, the offline indicator and the
// top-level error boundary.
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("@/shell/shell-layout", () => ({ ShellLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));

const codesFixture = JSON.parse(readFileSync(resolve(import.meta.dirname, "fixtures/chassis-http-codes.json"), "utf8")) as {
  source: string;
  codes: Record<string, string>;
};

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = createQueryClient({ retryDelay: () => 0 });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const problem = (status: number, code: string, retryable = false, instance?: string) =>
  new ApiError({ kind: "problem", status, code, retryable, problem: { type: "x", title: code, status, code, retryable, ...(instance && { instance }) } });
const notProblem = (status: number) => new ApiError({ kind: "unknown", status, code: "unknown" });
const shown = (error: ApiError, onRetry = () => {}) => render(<ProblemState error={error} onRetry={onRetry} />);
const retryButton = () => screen.queryByRole("button", { name: words["action.retry"] }) as HTMLButtonElement | null;

// The rows the app picks itself, shown by their own screens, not by a failed call.
const PICKED_BY_THE_APP = new Set(["sign-in-stalled", "not-found-or-no-access", "app-error"]);

// key -> the status column of design/message-catalogue.md.
const statusColumn = new Map(
  readFileSync(resolve(import.meta.dirname, "../../design/message-catalogue.md"), "utf8")
    .split("\n## Catalogue\n")[1]!
    .split("\n## ")[0]!
    .split("\n")
    .filter((line) => line.startsWith("| ") && !line.startsWith("| key |"))
    .map((line) => line.slice(2, -2).split(" | ") as [string, string]),
);

/** A failed call that should land on the row `key`. */
function errorFor(key: string): ApiError {
  if (key === "no-connection") return new ApiError({ kind: "unreachable", code: "unreachable" });
  const column = statusColumn.get(key)!;
  const status = Number(/\d{3}/.exec(column)?.[0] ?? (column.includes("5xx") ? 599 : 499));
  if (key.startsWith("status:")) return notProblem(key === "status:4xx" ? 499 : key === "status:5xx" ? 599 : status);
  return problem(status, key);
}

test.each(Object.keys(catalogue).filter((key) => !PICKED_BY_THE_APP.has(key)))("every row renders for its failure: %s", (key) => {
  shown(errorFor(key));
  const row = catalogue[key]!;
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toContain(row.title);
  expect(alert.textContent).toContain(row.body);
});

test("each row the app picks itself still exists in the catalogue", () => {
  for (const key of PICKED_BY_THE_APP) expect(catalogue[key]).toBeDefined();
});

test("every code in chassis-http's CODES table has a catalogue row", () => {
  expect(codesFixture.source).toMatch(/chassis-http 0\.12\.1/);
  const missing = Object.values(codesFixture.codes).filter((code) => catalogue[code] === undefined);
  expect(missing).toEqual([]);
});

test("an unknown code falls back by status", () => {
  shown(problem(503, "something-new", true));
  expect(screen.getByRole("alert").textContent).toContain(catalogue["status:503"]!.body);
});

test("a 500 offers no retry, and shows the code and instance for a bug report", () => {
  shown(problem(500, "internal-error", false, "/v1/examples"));
  expect(retryButton()).toBeNull();
  const alert = screen.getByRole("alert").textContent;
  expect(alert).toContain(fill(words["details.code"], { code: "internal-error" }));
  expect(alert).toContain(fill(words["details.instance"], { instance: "/v1/examples" }));
});

test("a 503 with retryable true offers retry, and Try again calls back", () => {
  const onRetry = vi.fn();
  shown(problem(503, "authz-unavailable", true), onRetry);
  fireEvent.click(retryButton()!);
  expect(onRetry).toHaveBeenCalledOnce();
});

test.each([
  ["forbidden", problem(403, "forbidden")],
  ["not-found", problem(404, "not-found")],
  ["deadline-exceeded", problem(504, "deadline-exceeded")],
])("a go-back row (%s) links back to the examples", (_, error) => {
  shown(error);
  expect(screen.getByRole("link", { name: words["action.to-list"] }).getAttribute("href")).toBe("/examples");
});

test("a row that is not go-back has no link back", () => {
  shown(problem(503, "unavailable", true));
  expect(screen.queryByRole("link")).toBeNull();
});

test.each([
  ["2", 2],
  ["0", 0],
  // Built when the test runs, not when test.each loads (CI's load-to-run gap pushed it past the tolerance), and
  // rounded up to a whole second, since an HTTP date drops the milliseconds.
  ["an HTTP date 5 s ahead", 5],
  ["soon", undefined],
])("Retry-After %s is read as %s seconds", (value, seconds) => {
  const header = value === "an HTTP date 5 s ahead" ? new Date(Math.ceil(Date.now() / 1000) * 1000 + 5_000).toUTCString() : value;
  const response = new Response("{}", { status: 429, headers: { "content-type": "application/json", "retry-after": header } });
  const error = toApiError(response, { message: "API rate limit exceeded" });
  if (seconds === undefined) expect(error.retryAfter).toBeUndefined();
  else expect(Math.abs(error.retryAfter! - seconds)).toBeLessThanOrEqual(1); // an HTTP date has whole seconds
});

test("Kong's 429 with Retry-After keeps Try again off until the wait is over", () => {
  vi.useFakeTimers();
  const onRetry = vi.fn();
  const response = new Response("{}", { status: 429, headers: { "content-type": "application/json", "retry-after": "3" } });
  shown(toApiError(response, { message: "API rate limit exceeded" }), onRetry);
  expect(screen.getByRole("alert").textContent).toContain(catalogue["status:429"]!.body);
  expect(retryButton()!.disabled).toBe(true);
  act(() => void vi.advanceTimersByTime(2_900));
  expect(retryButton()!.disabled).toBe(true);
  act(() => void vi.advanceTimersByTime(200));
  expect(retryButton()!.disabled).toBe(false);
  fireEvent.click(retryButton()!);
  expect(onRetry).toHaveBeenCalledOnce();
});

test("a 429 with no Retry-After offers Try again at once", () => {
  shown(notProblem(429));
  expect(retryButton()!.disabled).toBe(false);
});

// The offline indicator (design/screens.md, Shell: Offline).
function Reader({ run }: { run: () => Promise<string> }) {
  const query = useQuery({ queryKey: ["reader"], queryFn: run, retry: false });
  return <p>{query.data ?? ""}</p>;
}
const withIndicator = (ui: ReactNode = null) =>
  render(
    <QueryClientProvider client={queryClient}>
      <OfflineIndicator />
      {ui}
    </QueryClientProvider>,
  );
const indicator = () => screen.queryByRole("status", { name: catalogue["no-connection"]!.title });

test("offline: hidden while the browser is online and calls answer", () => {
  withIndicator();
  expect(indicator()).toBeNull();
});

test("offline: shown when the browser goes offline, hidden when it comes back", () => {
  withIndicator();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => void window.dispatchEvent(new Event("offline")));
  expect(indicator()!.textContent).toContain(catalogue["no-connection"]!.body);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  act(() => void window.dispatchEvent(new Event("online")));
  expect(indicator()).toBeNull();
});

test("offline: shown when a call gets no answer; Try again asks again and the answer hides it", async () => {
  let reachable = false;
  const run = vi.fn(async () => {
    if (!reachable) throw new ApiError({ kind: "unreachable", code: "unreachable" });
    return "answered";
  });
  withIndicator(<Reader run={run} />);
  expect(await screen.findByRole("status", { name: catalogue["no-connection"]!.title })).toBeTruthy();
  reachable = true;
  fireEvent.click(screen.getByRole("button", { name: words["action.retry"] }));
  expect(await screen.findByText("answered")).toBeTruthy();
  expect(indicator()).toBeNull();
  expect(run).toHaveBeenCalledTimes(2);
});

test("offline: shown on the first attempt with no answer, before the retries end", async () => {
  function Retrying() {
    useQuery({
      queryKey: ["retrying"],
      queryFn: async () => {
        throw new ApiError({ kind: "unreachable", code: "unreachable" });
      },
      retry: 3,
      retryDelay: 60_000,
    });
    return null;
  }
  withIndicator(<Retrying />);
  expect(await screen.findByRole("status", { name: catalogue["no-connection"]!.title })).toBeTruthy();
});

test("offline: a failure that got an answer does not show it", async () => {
  const run = vi.fn(async () => {
    throw problem(503, "unavailable", true);
  });
  withIndicator(<Reader run={run} />);
  await vi.waitFor(() => expect(run).toHaveBeenCalled());
  await act(async () => {});
  expect(indicator()).toBeNull();
});

// The top-level error boundary.
test("app error: a crash shows the app-error row and a bug report with the build stamp", () => {
  render(<AppError error={new TypeError("x is undefined")} />);
  const alert = screen.getByRole("alert").textContent;
  expect(alert).toContain(catalogue["app-error"]!.title);
  expect(alert).toContain(catalogue["app-error"]!.body);
  const report = screen.getByTestId("bug-report").textContent;
  expect(report).toContain(fill(words["details.build"], { build: `v${__BUILD_VERSION__} · ${__BUILD_COMMIT__}` }));
  expect(report).toContain(fill(words["details.code"], { code: "app-error" }));
  expect(report).not.toContain("x is undefined");
});

test("app error: a failed call shows its own row and its instance in the bug report", () => {
  render(<AppError error={problem(500, "internal-error", false, "/v1/examples/1")} />);
  expect(screen.getByRole("alert").textContent).toContain(catalogue["internal-error"]!.title);
  const report = screen.getByTestId("bug-report").textContent;
  expect(report).toContain(fill(words["details.code"], { code: "internal-error" }));
  expect(report).toContain(fill(words["details.instance"], { instance: "/v1/examples/1" }));
});

test("page not found shows the not-found row and the way back", () => {
  render(<NotFound />);
  expect(screen.getByRole("heading", { name: catalogue["not-found"]!.title })).toBeTruthy();
  expect(screen.getByText(catalogue["not-found"]!.body)).toBeTruthy();
  expect(screen.getByRole("link", { name: words["action.to-list"] })).toBeTruthy();
});
