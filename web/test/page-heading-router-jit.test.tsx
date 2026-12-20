// @vitest-environment happy-dom
import {
  createRootRoute,
  createRoute,
  createRouter,
  getRouteApi,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useEffect, useState, type ComponentType } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fill, words } from "../src/messages/words";

// Independent test for OP-457 (jit): PageHeading behind a real TanStack router
// on browser history, the way the app runs it (web/src/router.tsx, under
// StrictMode in main.tsx). The heading reads window.location, so these check the
// history is already updated when the new page's heading mounts, and that focus
// moves on return to an earlier page, after a heading that waits on a read, and when only the
// route's params change. Navigations run inside act, which commits the router's
// transition at once; page-heading-race.test.tsx covers the gap act hides.
const title = (page: string) => fill(words["page.title"], { page });
const h1 = (name: string) => screen.findByRole("heading", { level: 1, name });

type Heading = ComponentType<{ children: string; className?: string }>;
let PageHeading: Heading;

beforeEach(async () => {
  history.replaceState(null, "", "/a");
  // A fresh module per test, so the "last shown path" starts empty each time.
  vi.resetModules();
  PageHeading = (await import("../src/shell/page-heading")).PageHeading;
});
afterEach(cleanup);

function tree() {
  const root = createRootRoute({ component: Outlet });
  const itemRoute = createRoute({ getParentRoute: () => root, path: "/items/$id", component: Item });
  const items = getRouteApi("/items/$id");
  function Item() {
    const { id } = items.useParams();
    // As the detail page with its read already cached: the heading is there at once.
    return <PageHeading>{`Item ${id}`}</PageHeading>;
  }
  function Slow() {
    // As the detail page before its read answers: no heading, then the heading.
    const [ready, setReady] = useState(false);
    useEffect(() => {
      const timer = setTimeout(() => setReady(true), 30);
      return () => clearTimeout(timer);
    }, []);
    return ready ? <PageHeading>Slow page</PageHeading> : <p role="status">Loading</p>;
  }
  return root.addChildren([
    createRoute({ getParentRoute: () => root, path: "/a", component: () => <PageHeading>Alpha</PageHeading> }),
    createRoute({ getParentRoute: () => root, path: "/b", component: () => <PageHeading>Beta</PageHeading> }),
    createRoute({ getParentRoute: () => root, path: "/slow", component: Slow }),
    itemRoute,
  ]);
}

async function start(path: string, strict = false) {
  history.replaceState(null, "", path);
  const router = createRouter({ routeTree: tree() });
  await act(async () => {
    await router.load();
  });
  const app = <RouterProvider router={router} />;
  await act(async () => {
    render(strict ? <StrictMode>{app}</StrictMode> : app);
  });
  return router;
}

async function go(router: Awaited<ReturnType<typeof start>>, to: string) {
  await act(async () => {
    await router.navigate({ to } as never);
  });
}

test("jit router: a link to another page moves focus to its heading and sets the title; going back to the first page does the same", async () => {
  const router = await start("/a");
  await h1("Alpha");
  expect(document.activeElement).toBe(document.body);
  await go(router, "/b");
  const beta = await h1("Beta");
  await waitFor(() => expect(document.activeElement).toBe(beta));
  expect(document.title).toBe(title("Beta"));

  await go(router, "/a");
  const alpha = await h1("Alpha");
  await waitFor(() => expect(document.activeElement).toBe(alpha));
  expect(document.title).toBe(title("Alpha"));
});

test("jit router: a heading that appears after its read, on a new path, takes focus when it appears", async () => {
  const router = await start("/a");
  await h1("Alpha");
  await go(router, "/slow");
  const slow = await h1("Slow page");
  await waitFor(() => expect(document.activeElement).toBe(slow));
  expect(document.title).toBe(title("Slow page"));
});

test("jit router: under StrictMode (as main.tsx renders) a route change still moves focus", async () => {
  const router = await start("/a", true);
  await h1("Alpha");
  expect(document.activeElement).toBe(document.body);
  await go(router, "/b");
  const beta = await h1("Beta");
  await waitFor(() => expect(document.activeElement).toBe(beta));
  expect(document.title).toBe(title("Beta"));
});

test("jit router: moving to another example on the same route (only the id changes) moves focus to its heading", async () => {
  const router = await start("/items/1");
  await h1("Item 1");
  await go(router, "/items/2");
  const second = await h1("Item 2");
  expect(document.title).toBe(title("Item 2"));
  await waitFor(() => expect(document.activeElement).toBe(second));
});
