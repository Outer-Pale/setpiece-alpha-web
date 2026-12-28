// @vitest-environment happy-dom
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { passwordWords } from "../src/messages/password-words";
import { words } from "../src/messages/words";

// Independent tests for plan 3.10 (jit): My profile as the browser loads it when
// Keycloak sends the person back. The app's own route tree, shell and query
// client, as main.tsx puts them together, with a fake fetch.
const ALICE = { personId: "8baad7d9-1b2c-4d3e-8f40-5a6b7c8d9e0f", name: "Alice Test", email: "test-dev@example.test", organisation: "Development" };

let me: Record<string, unknown>;
let leave: (() => void) | undefined;
let assign: ReturnType<typeof vi.fn<(url: string) => void>>;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  me = ALICE;
  assign = vi.fn<(url: string) => void>();
  vi.stubGlobal("fetch", async (input: Request | string) => {
    const { pathname } = new URL(typeof input === "string" ? input : input.url, location.origin);
    // /auth/me takes a moment, so the page mounts well after the router has settled.
    if (pathname === "/auth/me") await new Promise((resolve) => setTimeout(resolve, 20));
    return new Response(JSON.stringify(pathname === "/auth/me" ? me : []), { headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  leave?.();
  leave = undefined;
  vi.unstubAllGlobals();
});

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

/** A fresh page load at `address`. */
async function load(address: string) {
  history.replaceState(null, "", address);
  vi.resetModules();
  const { router } = await import("../src/router");
  const { createQueryClient } = await import("../src/api");
  const { navigation, onApiError } = await import("../src/session/sign-in");
  navigation.assign = assign;
  leave = () => router.history.destroy();
  render(
    <StrictMode>
      <QueryClientProvider client={createQueryClient({ onError: onApiError })}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  await screen.findByRole("heading", { level: 1 }, { timeout: 3000 });
  await settle();
  return router;
}

test("jit arrive-changed: on the whole page the message shows with focus, the address stays clean, and coming back to My profile later doesn't repeat it", async () => {
  const router = await load("/me?kc_action_status=success");
  const done = screen.getByText(passwordWords["password.done"]);
  expect(document.activeElement).toBe(done);
  expect(location.pathname + location.search).toBe("/me");

  await act(() => router.navigate({ to: "/" }));
  await screen.findByRole("heading", { level: 1, name: words["home.heading"] });
  await act(() => router.navigate({ to: "/me" }));
  await screen.findByRole("heading", { level: 1, name: words["me.heading"] });
  await settle();
  expect(screen.getByRole("button", { name: passwordWords["password.submit"] })).toBeTruthy();
  expect(screen.queryByText(passwordWords["password.done"])).toBeNull();
  expect(location.search).toBe("");
});

test("jit focus-kept: using another button on the page keeps the message and doesn't pull focus back to it", async () => {
  await load("/me?kc_action_status=error");
  expect(screen.getByText(passwordWords["password.failed.title"])).toBeTruthy();
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: async () => {} } });
  const copy = screen.getByTestId("copy-person-id");
  copy.focus();
  fireEvent.click(copy);
  await waitFor(() => expect(screen.getByTestId("copy-status").textContent).toBe(words["me.copied"]));
  await settle();
  expect(document.activeElement).toBe(copy);
  expect(screen.getByText(passwordWords["password.failed.title"])).toBeTruthy();
  expect(screen.getByText(passwordWords["password.failed.body"])).toBeTruthy();
});

test("jit cancelled-again: a person with no name or email who cancelled sees the plain page and can start again", async () => {
  me = { ...ALICE, name: null, email: null };
  await load("/me?kc_action_status=cancelled");
  expect(screen.getByRole("heading", { level: 1, name: words["me.heading"] })).toBeTruthy();
  expect(screen.getByTestId("person-id").textContent).toBe(ALICE.personId);
  expect(screen.queryByText(passwordWords["password.done"])).toBeNull();
  expect(screen.queryByText(passwordWords["password.failed.title"])).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: passwordWords["password.submit"] }));
  expect(assign).toHaveBeenCalledTimes(1);
  const url = new URL(assign.mock.calls[0]![0], location.origin);
  expect(url.pathname).toBe("/auth/login");
  expect(url.searchParams.get("kc_action")).toBe("UPDATE_PASSWORD");
  expect(url.searchParams.get("return_to")).toBe("/me");
});
