// @vitest-environment happy-dom
import { QueryClientProvider, useMutation, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError, toApiError } from "../src/api/problem";
import { createQueryClient } from "../src/api/retry";
import { ProblemState } from "../src/examples/problem-state";
import { catalogue } from "../src/messages/catalogue";
import { fill, words } from "../src/messages/words";
import { AppError } from "../src/system/app-error";
import { OfflineIndicator } from "../src/system/offline";

// Independent tests for OP-435 (jit): the system states the change's own
// system.test.tsx does not reach.
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = createQueryClient({ retryDelay: () => 0 });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const retryButton = () => screen.queryByRole("button", { name: words["action.retry"] }) as HTMLButtonElement | null;
const kong429 = (retryAfter: string) =>
  toApiError(new Response("{}", { status: 429, headers: { "content-type": "application/json", "retry-after": retryAfter } }), {
    message: "API rate limit exceeded",
  });

test("jit retry-after-problem: a retryable Problem 429 with Retry-After also keeps Try again off until the wait is over", () => {
  vi.useFakeTimers();
  const body = { type: "x", title: "t", status: 429, code: "too-many-requests", retryable: true };
  const response = new Response(JSON.stringify(body), {
    status: 429,
    headers: { "content-type": "application/problem+json", "retry-after": "5" },
  });
  const error = toApiError(response, body);
  expect(error.retryAfter).toBe(5);
  render(<ProblemState error={error} onRetry={() => {}} />);
  expect(retryButton()!.disabled).toBe(true);
  act(() => void vi.advanceTimersByTime(4_900));
  expect(retryButton()!.disabled).toBe(true);
  act(() => void vi.advanceTimersByTime(200));
  expect(retryButton()!.disabled).toBe(false);
});

test("jit retry-after-again: a second 429 after the wait turns Try again off again; an answer with no Retry-After leaves it on", () => {
  vi.useFakeTimers();
  const view = render(<ProblemState error={kong429("2")} onRetry={() => {}} />);
  act(() => void vi.advanceTimersByTime(2_100));
  expect(retryButton()!.disabled).toBe(false);
  view.rerender(<ProblemState error={kong429("2")} onRetry={() => {}} />);
  expect(retryButton()!.disabled).toBe(true);
  act(() => void vi.advanceTimersByTime(2_100));
  expect(retryButton()!.disabled).toBe(false);
  view.rerender(<ProblemState error={kong429("4")} onRetry={() => {}} />);
  expect(retryButton()!.disabled).toBe(true);
  view.rerender(<ProblemState error={new ApiError({ kind: "unknown", status: 429, code: "unknown" })} onRetry={() => {}} />);
  expect(retryButton()!.disabled).toBe(false);
});

test("jit retry-after-long: a Retry-After longer than a timer can hold still keeps Try again off", () => {
  vi.useFakeTimers();
  // About 35 days: more than setTimeout's 2^31-1 ms, which would fire at once.
  render(<ProblemState error={kong429("3000000")} onRetry={() => {}} />);
  expect(retryButton()!.disabled).toBe(true);
  act(() => void vi.advanceTimersByTime(1_000));
  expect(retryButton()!.disabled).toBe(true);
  act(() => void vi.advanceTimersByTime(60 * 60 * 1_000));
  expect(retryButton()!.disabled).toBe(true);
});

const indicator = () => screen.queryByRole("status", { name: catalogue["no-connection"]!.title });

test("jit offline-at-start: the indicator shows when the browser is already offline as the shell mounts", () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  render(
    <QueryClientProvider client={queryClient}>
      <OfflineIndicator />
    </QueryClientProvider>,
  );
  expect(indicator()).not.toBeNull();
  expect(indicator()!.textContent).toContain(catalogue["no-connection"]!.body);
});

function Saver({ run }: { run: () => Promise<string> }) {
  const save = useMutation({ mutationFn: run });
  return (
    <>
      <button onClick={() => save.mutate()}>save</button>
      <p>{save.data ?? ""}</p>
    </>
  );
}

test("jit offline-change: a change that gets no answer shows the indicator, and a change that gets an answer hides it", async () => {
  let reachable = false;
  const run = vi.fn(async () => {
    if (!reachable) throw new ApiError({ kind: "unreachable", code: "unreachable" });
    return "saved";
  });
  render(
    <QueryClientProvider client={queryClient}>
      <OfflineIndicator />
      <Saver run={run} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "save" }));
  expect(await screen.findByRole("status", { name: catalogue["no-connection"]!.title })).toBeTruthy();
  reachable = true;
  fireEvent.click(screen.getByRole("button", { name: "save" }));
  expect(await screen.findByText("saved")).toBeTruthy();
  expect(indicator()).toBeNull();
});

test.each([
  ["a string", "boom"],
  ["undefined", undefined],
  ["null", null],
  ["a plain object", { message: "secret detail" }],
])("jit app-error-non-error: a thrown %s shows the app-error row and a bug report, never its text", (_, thrown) => {
  render(<AppError error={thrown} />);
  const alert = screen.getByRole("alert").textContent;
  expect(alert).toContain(catalogue["app-error"]!.title);
  expect(alert).toContain(catalogue["app-error"]!.body);
  const report = screen.getByTestId("bug-report").textContent!;
  expect(report).toContain(fill(words["details.build"], { build: `v${__BUILD_VERSION__} · ${__BUILD_COMMIT__}` }));
  expect(report).toContain(fill(words["details.code"], { code: "app-error" }));
  expect(report).not.toContain("boom");
  expect(report).not.toContain("secret detail");
});
