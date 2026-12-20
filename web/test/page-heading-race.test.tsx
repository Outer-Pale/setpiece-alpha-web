// @vitest-environment happy-dom
import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, expect, test } from "vitest";
import { PageHeading } from "../src/shell/page-heading";

// OP-457 review: the router pushes the new URL at once but commits the new page
// in a transition. If the outgoing page re-renders in between (as the list does
// when Create's refetch lands), its heading must not take the focus move.
// Outside act, so the router's real transition scheduling applies.
afterEach(cleanup);

let n = 0;
const subs = new Set<() => void>();
const store = {
  sub: (f: () => void) => (subs.add(f), () => void subs.delete(f)),
  get: () => n,
  bump: () => {
    n++;
    subs.forEach((f) => f());
  },
};

test("an outgoing page re-rendering during the route transition does not steal the focus move", async () => {
  history.replaceState(null, "", "/list");
  const root = createRootRoute({ component: Outlet });
  function List() {
    useSyncExternalStore(store.sub, store.get);
    return <PageHeading>List</PageHeading>;
  }
  const tree = root.addChildren([
    createRoute({ getParentRoute: () => root, path: "/list", component: List }),
    createRoute({ getParentRoute: () => root, path: "/detail", component: () => <PageHeading>Detail</PageHeading> }),
  ]);
  const router = createRouter({ routeTree: tree });
  await act(async () => {
    await router.load();
  });
  await act(async () => {
    render(<RouterProvider router={router} />);
  });
  await screen.findByRole("heading", { name: "List" });
  const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = g.IS_REACT_ACT_ENVIRONMENT;
  g.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    void router.navigate({ to: "/detail" });
    for (let i = 0; i < 5; i++) await Promise.resolve();
    store.bump();
    const detail = await screen.findByRole("heading", { name: "Detail" });
    await waitFor(() => expect(document.activeElement).toBe(detail), { timeout: 500 });
  } finally {
    g.IS_REACT_ACT_ENVIRONMENT = before;
  }
});
