import { createRootRoute, createRoute, createRouter, Outlet, redirect } from "@tanstack/react-router";
import { PeoplePage } from "./organisation/people-page";
import { Example } from "./routes/example";
import { Examples } from "./routes/examples";
import { Home } from "./routes/home";
import { Me } from "./routes/me";
import { NotFound } from "./routes/not-found";
import { Person } from "./routes/person";
import { SignedOut } from "./routes/signed-out";
import { ShellLayout } from "./shell/shell-layout";
import { AppError } from "./system/app-error";

// Routes from design/site-map.md. Code-based: eight routes need no generated tree.
// AppError is the top-level error boundary (OP-435).
const root = createRootRoute({ component: Outlet, notFoundComponent: NotFound, errorComponent: AppError });
const shell = createRoute({ getParentRoute: () => root, id: "shell", component: ShellLayout });

const routeTree = root.addChildren([
  shell.addChildren([
    createRoute({ getParentRoute: () => shell, path: "/", component: Home }),
    createRoute({ getParentRoute: () => shell, path: "/examples", component: Examples }),
    createRoute({ getParentRoute: () => shell, path: "/examples/$id", component: Example }),
    createRoute({ getParentRoute: () => shell, path: "/me", component: Me }),
    createRoute({
      getParentRoute: () => shell,
      path: "/organisation",
      // The only section so far.
      beforeLoad: () => {
        throw redirect({ to: "/organisation/people", replace: true });
      },
    }),
    createRoute({ getParentRoute: () => shell, path: "/organisation/people", component: PeoplePage }),
    createRoute({ getParentRoute: () => shell, path: "/organisation/people/$id", component: Person }),
  ]),
  createRoute({ getParentRoute: () => root, path: "/signed-out", component: SignedOut }),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
