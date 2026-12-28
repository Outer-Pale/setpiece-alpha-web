// @vitest-environment happy-dom
import { QueryClientProvider } from "@tanstack/react-query";
import { createBrowserHistory, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { peopleWords as w } from "../src/messages/people-words";
import { router } from "../src/router";
import { navigation } from "../src/session/sign-in";

// Independent test for plan 3.6 (jit): the way back from two-step sign-in through the real routes and the browser's own
// address. The shell is a stand-in.
vi.mock("../src/shell/shell-layout", async () => {
  const { Outlet } = await import("@tanstack/react-router");
  return { ShellLayout: () => <Outlet /> };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("jit real-routes: the address that comes back shows O4 on the person's page, and going on to the list shows O3 again", async () => {
  const id = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
  const json = (status: number, type: string, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": type } });
  navigation.assign = vi.fn();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", async (input: Request | string) => {
    const path = new URL(typeof input === "string" ? input : input.url, location.origin).pathname;
    if (path === "/auth/me") return json(200, "application/json", { personId: "0a5c1f2e-1111-4a11-8a11-000000000001", name: "Alice Example", email: null, organisation: "Development" });
    if (path === "/api/v1/people/me") return json(200, "application/json", { admin: true });
    return json(403, "application/problem+json", { type: "about:blank", title: "", status: 403, code: "two-step-needed", retryable: false });
  });
  const returnTo = (call: number) =>
    new URL(vi.mocked(navigation.assign).mock.calls[call]![0], location.origin).searchParams.get("return_to");

  history.replaceState(null, "", `/organisation/people/${id}#two-step`);
  router.update({ ...router.options, history: createBrowserHistory() });
  await act(async () => void (await router.load()));
  render(
    <QueryClientProvider client={createQueryClient({ retryDelay: () => 0 })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: w["two-step.stalled.title"] });
  fireEvent.click(screen.getByRole("button", { name: w["two-step.submit"] }));
  expect(returnTo(0)).toBe(`/organisation/people/${id}#two-step`);

  // The menu's way to the list: nobody has just signed in for this page.
  await act(async () => void (await router.navigate({ to: "/organisation/people" })));
  await screen.findByRole("heading", { level: 1, name: w["two-step.title"] });
  fireEvent.click(screen.getByRole("button", { name: w["two-step.submit"] }));
  expect(returnTo(1)).toBe("/organisation/people#two-step");
});
