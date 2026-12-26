// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { exampleKeys } from "../src/api/hooks";
import { createQueryClient } from "../src/api/retry";
import { ExamplesPage } from "../src/examples/examples-page";
import { words } from "../src/messages/words";

// Independent test of the "Shared with me" filter (plan 2.12) through the real API
// layer: which words show depends on how many rows the list held, not on how many
// the filter left (design/screens.md, None shared in the latest 50).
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
