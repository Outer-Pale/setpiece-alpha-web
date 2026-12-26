// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { exampleKeys } from "../src/api/hooks";
import { createQueryClient } from "../src/api/retry";
import { ExamplesPage } from "../src/examples/examples-page";
import { words } from "../src/messages/words";

// Independent tests of the "Shared with me" filter (plan 2.12) through the real API layer.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, params, children }: { to: string; params?: { id: string }; children: ReactNode }) => (
    <a href={params ? to.replace("$id", params.id) : to}>{children}</a>
  ),
}));

let answers: (Response | Promise<Response>)[];
let requests: Request[];
let queryClient: QueryClient;

beforeEach(() => {
  answers = [];
  requests = [];
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("fetch", async (request: Request) => {
    requests.push(request);
    const next = answers.shift();
    if (next === undefined) throw new Error("fake fetch: no answer left");
    return next;
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const row = (n: number, name: string, change: boolean, share: boolean) => ({
  id: `019b3a1e-0000-7000-8000-${String(n).padStart(12, "0")}`,
  name,
  version: 1,
  access: { change, share },
});
const show = () => render(<QueryClientProvider client={queryClient}><ExamplesPage /></QueryClientProvider>);
const radio = (key: "examples.filter.all" | "examples.filter.shared") => screen.getByRole<HTMLInputElement>("radio", { name: words[key] });
const names = () => screen.queryAllByRole("link").map((a) => a.textContent);
const reread = () => act(() => queryClient.invalidateQueries({ queryKey: exampleKeys.list() }));

test("jit filter: choosing sends no request; a new share appears and a removed one goes on the next read; each choice keeps its own empty state", async () => {
  const own = row(1, "Bob's own", true, true);
  answers.push(json(200, [own]));
  show();
  await screen.findByRole("link", { name: "Bob's own" });
  fireEvent.click(radio("examples.filter.shared"));
  fireEvent.click(radio("examples.filter.all"));
  fireEvent.click(radio("examples.filter.shared"));
  expect(screen.getByRole("heading", { name: words["examples.shared.empty.title"] })).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(requests).toHaveLength(1);

  answers.push(json(200, [row(2, "From Alice", false, false), own]));
  await reread();
  await waitFor(() => expect(names()).toEqual(["From Alice"]));
  expect(screen.queryByText(words["examples.shared.empty.title"])).toBeNull();

  // Access removed, and the person's own example deleted: nothing at all is left.
  answers.push(json(200, []));
  await reread();
  expect(await screen.findByRole("heading", { name: words["examples.shared.empty.title"] })).toBeTruthy();
  expect(names()).toEqual([]);
  expect(screen.queryByText(words["examples.empty.title"])).toBeNull();

  fireEvent.click(radio("examples.filter.all"));
  expect(screen.getByRole("heading", { name: words["examples.empty.title"] })).toBeTruthy();
  expect(screen.queryByText(words["examples.shared.empty.title"])).toBeNull();
});

test("jit filter: Shared with me shows exactly the rows labelled Viewer, in the API's order and linking to their own pages", async () => {
  const rows = [
    row(6, "Bob's own", true, true),
    row(5, "Zed, from Alice", false, false),
    row(4, "Change only", true, false),
    row(3, "Share only", false, true),
    row(2, "Alpha, from Carol", false, false),
  ];
  answers.push(json(200, rows));
  show();
  await screen.findByRole("link", { name: "Bob's own" });
  const labelledViewer = screen
    .getAllByRole("listitem")
    .filter((item) => item.textContent?.includes(words["access.viewer"]))
    .map((item) => item.querySelector("a")?.textContent);

  fireEvent.click(radio("examples.filter.shared"));
  expect(names()).toEqual(["Zed, from Alice", "Alpha, from Carol"]);
  expect(names()).toEqual(labelledViewer);
  expect(screen.queryByText(words["access.owner"])).toBeNull();
  expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([`/examples/${rows[1]!.id}`, `/examples/${rows[4]!.id}`]);
});

test("jit filter: a choice made while loading holds through a failure, Try again and the answer, and never shows the person's own rows", async () => {
  let answer!: (response: Response) => void;
  answers.push(new Promise<Response>((resolve) => (answer = resolve)));
  show();
  expect(screen.getByRole("status", { name: words["examples.loading"] })).toBeTruthy();
  const shared = radio("examples.filter.shared");
  shared.focus();
  fireEvent.click(shared);

  // Kong's own 503 is no Problem, so it is not retried by itself.
  await act(async () => answer(json(503, { message: "failure to get a peer from the ring-balancer" })));
  const retry = await screen.findByRole("button", { name: words["action.retry"] });
  expect(radio("examples.filter.shared").checked).toBe(true);
  expect(radio("examples.filter.all").checked).toBe(false);
  // The control survived the state change, so a keyboard user keeps their place.
  expect(document.activeElement).toBe(radio("examples.filter.shared"));

  answers.push(json(200, [row(2, "Bob's own", true, true), row(1, "From Alice", false, false)]));
  fireEvent.click(retry);
  await screen.findByRole("link", { name: "From Alice" });
  expect(names()).toEqual(["From Alice"]);
  expect(radio("examples.filter.shared").checked).toBe(true);
  expect(screen.getByText(words["examples.shared.cap"])).toBeTruthy();
});

const owned = (count: number) => Array.from({ length: count }, (_, i) => row(100 - i, `Own ${i}`, true, true));
test("jit filter: a full list with one shared row shows that row and its note; once it goes, the words follow the size of the whole list", async () => {
  answers.push(json(200, [...owned(49), row(1, "Oldest, from Alice", false, false)]));
  show();
  await screen.findByRole("link", { name: "Oldest, from Alice" });
  expect(names()).toHaveLength(50);
  fireEvent.click(radio("examples.filter.shared"));
  expect(names()).toEqual(["Oldest, from Alice"]);
  expect(screen.getByText(words["examples.shared.cap"])).toBeTruthy();
  expect(screen.queryByText(words["examples.shared.none-in-50.title"])).toBeNull();

  // Bob made one more, which pushed Alice's out of the latest 50: it is still shared, so never "Nothing shared".
  answers.push(json(200, owned(50)));
  await reread();
  expect(await screen.findByRole("heading", { name: words["examples.shared.none-in-50.title"] })).toBeTruthy();
  expect(screen.getByText(words["examples.shared.none-in-50.body"])).toBeTruthy();
  expect(screen.queryByText(words["examples.shared.empty.title"])).toBeNull();

  answers.push(json(200, owned(49)));
  await reread();
  expect(await screen.findByRole("heading", { name: words["examples.shared.empty.title"] })).toBeTruthy();
  expect(screen.queryByText(words["examples.shared.none-in-50.title"])).toBeNull();

  fireEvent.click(radio("examples.filter.all"));
  expect(names()).toHaveLength(49);
  expect(screen.getByText(words["examples.cap"])).toBeTruthy();
  expect(screen.queryByText(words["examples.shared.cap"])).toBeNull();
});
