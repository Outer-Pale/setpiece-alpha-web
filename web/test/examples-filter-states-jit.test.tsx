// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplesPage } from "../src/examples/examples-page";
import { words } from "../src/messages/words";

// Independent test of the "Shared with me" filter (plan 2.12) through the real API
// layer: the filter shows in every state, so a choice made before the list has
// answered must still hold when it does, after a failure and Try again too.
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
