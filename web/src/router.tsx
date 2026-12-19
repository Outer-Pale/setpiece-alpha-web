import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { Example } from "./routes/example";
import { Examples } from "./routes/examples";
import { Home } from "./routes/home";
import { Me } from "./routes/me";
import { NotFound } from "./routes/not-found";
import { SignedOut } from "./routes/signed-out";
import { ShellLayout } from "./shell/shell-layout";

// Routes from design/site-map.md. Code-based: six routes need no generated tree.
const root = createRootRoute({ component: Outlet, notFoundComponent: NotFound });
const shell = createRoute({ getParentRoute: () => root, id: "shell", component: ShellLayout });

const routeTree = root.addChildren([
  shell.addChildren([
    createRoute({ getParentRoute: () => shell, path: "/", component: Home }),
    createRoute({ getParentRoute: () => shell, path: "/examples", component: Examples }),
    createRoute({ getParentRoute: () => shell, path: "/examples/$id", component: Example }),
    createRoute({ getParentRoute: () => shell, path: "/me", component: Me }),
  ]),
  createRoute({ getParentRoute: () => root, path: "/signed-out", component: SignedOut }),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
