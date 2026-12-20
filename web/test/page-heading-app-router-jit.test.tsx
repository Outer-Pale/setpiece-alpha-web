// @vitest-environment happy-dom
import { RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { catalogue } from "../src/messages/catalogue";
import { fill, words } from "../src/messages/words";

// Independent test for OP-457 (jit): the app's own route tree (web/src/router.tsx)
// on its default browser history, with the real Home, Page not found and Signed
// out screens. The shell is a stand-in (it waits on /auth/me).
vi.mock("../src/shell/shell-layout", async () => {
  const { Outlet } = await import("@tanstack/react-router");
  return { ShellLayout: ({ children }: { children?: ReactNode }) => <>{children ?? <Outlet />}</> };
});

afterEach(cleanup);

const title = (page: string) => fill(words["page.title"], { page });
const h1 = (name: string) => screen.findByRole("heading", { level: 1, name });

test("jit app-router: first load leaves focus alone; Signed out, Page not found and Home again each take focus and set the title", async () => {
  history.replaceState(null, "", "/");
  vi.resetModules(); // a fresh router and a fresh "last shown path"
  const { router } = await import("../src/router");
  await act(async () => {
    await router.load();
  });
  await act(async () => {
    render(<RouterProvider router={router} />);
  });

  await h1(words["home.heading"]);
  expect(document.title).toBe(title(words["home.heading"]));
  expect(document.activeElement).toBe(document.body);

  await act(async () => {
    await router.navigate({ to: "/signed-out" });
  });
  const signedOut = await h1(words["signed-out.heading"]);
  await waitFor(() => expect(document.activeElement).toBe(signedOut));
  expect(document.title).toBe(title(words["signed-out.heading"]));

  await act(async () => {
    await router.navigate({ to: "/no-such-page" as never });
  });
  const notFound = await h1(catalogue["not-found"]!.title);
  await waitFor(() => expect(document.activeElement).toBe(notFound));
  expect(document.title).toBe(title(catalogue["not-found"]!.title));

  await act(async () => {
    await router.navigate({ to: "/" });
  });
  const home = await h1(words["home.heading"]);
  await waitFor(() => expect(document.activeElement).toBe(home));
  expect(document.title).toBe(title(words["home.heading"]));
});
