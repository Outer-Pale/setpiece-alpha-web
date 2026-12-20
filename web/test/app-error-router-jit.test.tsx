// @vitest-environment happy-dom
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { ApiError } from "../src/api/problem";
import { catalogue } from "../src/messages/catalogue";
import { fill, words } from "../src/messages/words";

// Independent test for OP-435 (jit): the real route tree sends a screen that
// throws while it renders to the root's error boundary, not to TanStack's
// default screen. The shell and the two screens are stand-ins.
const thrown = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("../src/shell/shell-layout", async () => {
  const { Outlet } = await import("@tanstack/react-router");
  return { ShellLayout: () => <Outlet /> };
});
vi.mock("../src/routes/home", () => ({
  Home: () => {
    throw thrown.value;
  },
}));
vi.mock("../src/routes/examples", () => ({
  Examples: () => {
    throw thrown.value;
  },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function visit(path: string, makeThrown: (fresh: typeof ApiError) => unknown) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.resetModules(); // a fresh router per test: the module's router is a singleton
  // The fresh modules have their own ApiError class, which AppError checks with instanceof.
  thrown.value = makeThrown((await import("../src/api/problem")).ApiError);
  const { router } = await import("../src/router");
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  render(<RouterProvider router={router} />);
}

test("jit root-boundary: a crash in a shell screen shows the app-error row and the bug report", async () => {
  await visit("/", () => new TypeError("x is undefined"));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(catalogue["app-error"]!.title);
  expect(alert.textContent).toContain(catalogue["app-error"]!.body);
  const report = screen.getByTestId("bug-report").textContent!;
  expect(report).toContain(fill(words["details.code"], { code: "app-error" }));
  expect(report).not.toContain("x is undefined");
});

test("jit root-boundary: a failed call thrown by a screen shows its own row and instance", async () => {
  await visit("/examples", (FreshApiError) => new FreshApiError({
    kind: "problem",
    status: 503,
    code: "authz-unavailable",
    retryable: true,
    problem: { type: "x", title: "t", status: 503, code: "authz-unavailable", retryable: true, instance: "/v1/examples" },
  }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(catalogue["authz-unavailable"]!.body);
  const report = screen.getByTestId("bug-report").textContent!;
  expect(report).toContain(fill(words["details.code"], { code: "authz-unavailable" }));
  expect(report).toContain(fill(words["details.instance"], { instance: "/v1/examples" }));
});
