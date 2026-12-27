import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { vi } from "vitest";
import { createQueryClient } from "../../src/api/retry";
import { ExamplePage } from "../../src/examples/example-page";
import { shareWords } from "../../src/messages/share-words";
import { fill } from "../../src/messages/words";

// A small Setpiece behind a fake fetch, for tests that drive the Share dialog through the real API layer: it checks
// If-Match, moves the version and keeps who has access. `once` puts other answers in front of its own.

export const ID = "019b3a1e-0000-7000-8000-000000000001";
export const ALICE = "0a5c1f2e-1111-4a11-8a11-000000000001";
export const BOB = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
export const CAROL = "2c5f39cb-3ab2-42e3-994a-1127e4ddb538";

type Person = { id: string; name?: string; email?: string };
type Answer = Response | Error | Promise<Response>;
type Route = "me" | "example" | "examples" | "people" | "holders" | "share" | "unshare";

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
export const problem = (status: number, code: string, retryable = false, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ type: "https://example.test/" + code, title: code, status, code, retryable, ...extra }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
/** One answer and the retry policy's three more. */
export const always = (make: () => Response) => [make(), make(), make(), make()];

export function setpiece() {
  const queryClient: QueryClient = createQueryClient({ retryDelay: () => 0 });
  const queued: Partial<Record<Route, Answer[]>> = {};
  const seen: { route: Route; request: Request }[] = [];
  const state = {
    version: 1,
    access: { change: true, share: true },
    people: [
      { id: ALICE, name: "Alice Example", email: "alice@example.test" },
      { id: BOB, name: "Bob Example", email: "bob@example.test" },
      { id: CAROL, name: "Carol Jones", email: "carol@example.test" },
    ] as Person[],
    holders: [{ user: ALICE, relation: "owner" }] as { user: string; relation: "owner" | "viewer" }[],
  };
  const example = () => json(200, { id: ID, name: "Plan", version: state.version, access: state.access }, { etag: `"${state.version}"` });
  const changed = (request: Request, change: () => void) => {
    if (request.headers.get("if-match") !== `"${state.version}"`) return problem(412, "precondition-failed");
    change();
    state.version++;
    return json(200, { id: ID, name: "Plan", version: state.version }, { etag: `"${state.version}"` });
  };
  const own: Record<Route, (request: Request, path: string) => Response | Promise<Response>> = {
    me: () => json(200, { personId: ALICE, name: "Alice Example", email: "alice@example.test", organisation: "Development" }),
    example,
    examples: () => json(200, []),
    people: () => json(200, { items: state.people }),
    holders: () => json(200, { items: state.holders }),
    share: async (request) => {
      const { user } = (await request.clone().json()) as { user: string };
      return changed(request, () => state.holders.push({ user, relation: "viewer" }));
    },
    unshare: (request, path) => changed(request, () => (state.holders = state.holders.filter((h) => h.user !== path.split("/").pop()))),
  };
  const routeOf = (method: string, path: string): Route =>
    path === "/auth/me" ? "me"
    : path === "/api/v1/people" ? "people"
    : path === "/api/v1/examples" ? "examples"
    : path.endsWith("/holders") ? "holders"
    : method === "POST" ? "share"
    : method === "DELETE" ? "unshare"
    : "example";
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(input, location.origin), init);
    const path = new URL(request.url).pathname;
    const route = routeOf(request.method, path);
    seen.push({ route, request });
    const next = queued[route]?.shift();
    if (next instanceof Error) throw next;
    return next ? await next : own[route](request, path);
  });
  return {
    state,
    queryClient,
    once: (route: Route, ...answers: Answer[]) => void (queued[route] = [...(queued[route] ?? []), ...answers]),
    /** Holds the route's next answer until called. */
    hold: (route: Route) => {
      let release!: (answer: Response) => void;
      queued[route] = [...(queued[route] ?? []), new Promise<Response>((resolve) => (release = resolve))];
      return release;
    },
    sent: (route: Route) => seen.filter((one) => one.route === route).map((one) => one.request),
    stop: () => {
      cleanup();
      queryClient.clear();
      vi.unstubAllGlobals();
    },
  };
}

export const headers = (requests: Request[], name: "if-match" | "idempotency-key") => requests.map((r) => r.headers.get(name));

export const dialog = () => screen.getByRole("dialog", { name: shareWords["share.heading"] });
export const inDialog = (name: string) => within(dialog()).getByRole("button", { name });
export const pressInDialog = (name: string) => fireEvent.click(inDialog(name));
export const search = () => within(dialog()).getByLabelText<HTMLInputElement>(shareWords["share.search"]);
export const type = (value: string) => fireEvent.change(search(), { target: { value } });
export const removeButton = (person: string) => fill(shareWords["holders.remove.label"], { person });

export async function openPage(queryClient: QueryClient) {
  render(
    <QueryClientProvider client={queryClient}>
      <ExamplePage id={ID} />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: "Plan" });
}

export const openShare = () => fireEvent.click(screen.getByRole("button", { name: shareWords["share.submit"] }));

/** Opens the page and the dialog, and waits for the list. */
export async function openDialog(queryClient: QueryClient) {
  await openPage(queryClient);
  openShare();
  await waitFor(() => within(dialog()).getByRole("button", { name: shareWords["share.submit"] }));
  await waitFor(() => {
    if (within(dialog()).queryByText(shareWords["holders.loading"])) throw new Error("still loading");
  });
}

/** Finds someone by what is typed and chooses the row that names them. */
export async function choose(typed: string, label: RegExp) {
  type(typed);
  fireEvent.click(await within(dialog()).findByRole("button", { name: label }));
}
export async function shareWith(typed: string, label: RegExp) {
  await choose(typed, label);
  pressInDialog(shareWords["share.submit"]);
}
/** Presses Remove in the person's row, then Remove access. */
export async function remove(person: string) {
  fireEvent.click(await within(dialog()).findByRole("button", { name: removeButton(person) }));
  pressInDialog(shareWords["unshare.submit"]);
}
