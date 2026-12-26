// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplesPage } from "../src/examples/examples-page";
import { words } from "../src/messages/words";

// Independent test of the "Shared with me" filter (plan 2.12) through the real API
// layer: the filter and the Owner or Viewer label must never disagree, and either
// `access` flag alone means Owner (src/examples/access.ts).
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
