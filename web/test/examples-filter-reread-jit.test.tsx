// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { exampleKeys } from "../src/api/hooks";
import { createQueryClient } from "../src/api/retry";
import { ExamplesPage } from "../src/examples/examples-page";
import { words } from "../src/messages/words";

// Independent test of the "Shared with me" filter (plan 2.12) through the real API
// layer: choosing asks the API nothing, and a later read of the list (another
// person shared or removed access meanwhile) shows under the choice already made.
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
