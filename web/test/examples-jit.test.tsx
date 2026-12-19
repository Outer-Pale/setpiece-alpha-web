// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplePage } from "../src/examples/example-page";
import { ExamplesPage } from "../src/examples/examples-page";
import { catalogue } from "../src/messages/catalogue";
import { words } from "../src/messages/words";

// Independent tests of the list and detail pages (OP-434) through the real API
// layer: the real hooks, the real retry policy and a fake fetch, so the screens
// are checked against what the layer actually hands them.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, params, children }: { to: string; params?: { id: string }; children: ReactNode }) => (
    <a href={params ? to.replace("$id", params.id) : to}>{children}</a>
  ),
}));

const ID = "019b3a1e-0000-7000-8000-000000000001";

let answers: (Response | Error)[];
let requests: Request[];
let queryClient: QueryClient;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const problem = (status: number, code: string, retryable = false, extra: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({ type: "https://outer-pale.github.io/set-piece-project/problems/" + code, title: code, status, code, retryable, ...extra }),
    { status, headers: { "content-type": "application/problem+json" } },
  );

beforeEach(() => {
  answers = [];
  requests = [];
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("fetch", async (request: Request) => {
    requests.push(request);
    const next = answers.shift();
    if (next === undefined) throw new Error("fake fetch: no answer left");
    if (next instanceof Error) throw next;
    return next;
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const show = (ui: ReactNode) => render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);

test.each([
  ["a 404 Problem", () => problem(404, "not-found")],
  ["a 403 Problem", () => problem(403, "forbidden")],
  ["a 400 Problem", () => problem(400, "bad-request")],
  ["a plain-JSON 404 from Kong", () => json(404, { message: "no Route matched with those values" })],
])("detail: %s on the read is the not-available state after exactly one request", async (_, answer) => {
  answers.push(answer());
  show(<ExamplePage id={ID} />);
  const state = catalogue["not-found-or-no-access"]!;
  expect(await screen.findByText(state.title)).toBeTruthy();
  await settle();
  expect(requests).toHaveLength(1);
  expect(screen.queryByRole("button")).toBeNull();
});

test("detail: reads its own URL with the CSRF header and shows the name and version from the real answer", async () => {
  answers.push(json(200, { id: ID, name: "Quarterly plan", version: 7, access: { change: true, share: true } }, { etag: '"7"' }));
  show(<ExamplePage id={ID} />);
  expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Quarterly plan");
  expect(screen.getByText("Version 7")).toBeTruthy();
  expect(requests).toHaveLength(1);
  const request = requests[0]!;
  expect(request.method).toBe("GET");
  expect(new URL(request.url).pathname).toBe(`/api/v1/examples/${ID}`);
  expect(request.headers.get("x-setpiece-csrf")).toBe("1");
});

test("list: a 403 on the list read is the forbidden row, not the detail's not-available state", async () => {
  answers.push(problem(403, "forbidden"));
  show(<ExamplesPage />);
  expect(await screen.findByText(catalogue.forbidden!.title)).toBeTruthy();
  expect(screen.queryByText(catalogue["not-found-or-no-access"]!.title)).toBeNull();
  expect(screen.queryByRole("button", { name: words["action.retry"] })).toBeNull();
});

test("list: Kong's non-Problem 503 shows the status:503 row with Try again, and Try again loads the list", async () => {
  answers.push(json(503, { message: "failure to get a peer from the ring-balancer" }));
  show(<ExamplesPage />);
  expect(await screen.findByText(catalogue["status:503"]!.body)).toBeTruthy();
  answers.push(json(200, [{ id: ID, name: "Back again", version: 1, access: { change: true, share: true } }]));
  fireEvent.click(screen.getByRole("button", { name: words["action.retry"] }));
  expect(await screen.findByRole("link", { name: "Back again" })).toBeTruthy();
});

test("list: no answer at all shows no-connection with Try again", async () => {
  for (let i = 0; i < 10; i++) answers.push(new TypeError("fetch failed"));
  show(<ExamplesPage />);
  expect(await screen.findByText(catalogue["no-connection"]!.title)).toBeTruthy();
  expect(screen.getByRole("button", { name: words["action.retry"] })).toBeTruthy();
});

test("list: the details line shows the code and instance, never the Problem's detail", async () => {
  answers.push(
    problem(500, "internal-error", false, { detail: "relation examples_secret does not exist at pg pool 3", instance: "/v1/examples#trace-4bf92f35" }),
  );
  show(<ExamplesPage />);
  expect(await screen.findByText(catalogue["internal-error"]!.title)).toBeTruthy();
  const text = document.body.textContent ?? "";
  expect(text).toContain("Code: internal-error");
  expect(text).toContain("Reference: /v1/examples#trace-4bf92f35");
  expect(text).not.toContain("examples_secret");
  expect(screen.queryByRole("button", { name: words["action.retry"] })).toBeNull();
});

test("list: rows keep the API's order exactly, with no client-side sort", async () => {
  const rows = [
    { id: "019b3a1e-0000-7000-8000-00000000000a", name: "Middle", version: 1, access: { change: true, share: true } },
    { id: "019b3a1e-0000-7000-8000-00000000000f", name: "Zed", version: 1, access: { change: true, share: true } },
    { id: "019b3a1e-0000-7000-8000-000000000001", name: "Alpha", version: 1, access: { change: true, share: true } },
  ];
  answers.push(json(200, rows));
  show(<ExamplesPage />);
  await screen.findByRole("link", { name: "Middle" });
  expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Middle", "Zed", "Alpha"]);
  expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(rows.map((r) => `/examples/${r.id}`));
});
