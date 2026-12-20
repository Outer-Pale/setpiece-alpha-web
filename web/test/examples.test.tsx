// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "../src/api/problem";
import { ExamplePage } from "../src/examples/example-page";
import { ExamplesPage } from "../src/examples/examples-page";
import { catalogue } from "../src/messages/catalogue";
import { words } from "../src/messages/words";

// One test per state of the list and detail pages (design/screens.md), with
// the API hooks mocked (OP-434 acceptance 1).
const action = () => ({ isPending: false, error: null, mutate: vi.fn(), retry: vi.fn(), reset: vi.fn() });
const api = vi.hoisted(() => ({ useExamples: vi.fn(), useExample: vi.fn(), useCreateExample: vi.fn(), useRenameExample: vi.fn(), useDeleteExample: vi.fn(), useShareExample: vi.fn(), useUnshareExample: vi.fn() }));
vi.mock("@/api", async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, params, children }: { to: string; params?: { id: string }; children: ReactNode }) => (
    <a href={params ? to.replace("$id", params.id) : to}>{children}</a>
  ),
}));

const ID = "019b3a1e-0000-7000-8000-000000000001";
const refetch = vi.fn();
const problem = (status: number, code: string, retryable: boolean) =>
  new ApiError({ kind: "problem", status, code, retryable, problem: { type: "x", title: code, status, code, retryable, instance: "/v1/examples" } });
const query = (state: object) => ({ isPending: false, isError: false, data: undefined, error: null, refetch, isFetching: false, ...state });

beforeEach(() => {
  refetch.mockReset();
  for (const hook of [api.useCreateExample, api.useRenameExample, api.useDeleteExample, api.useShareExample, api.useUnshareExample]) hook.mockReturnValue(action());
});
afterEach(cleanup);

test("list: loading", () => {
  api.useExamples.mockReturnValue(query({ isPending: true }));
  render(<ExamplesPage />);
  expect(screen.getByRole("status", { name: words["examples.loading"] })).toBeTruthy();
});

test("list: empty", () => {
  api.useExamples.mockReturnValue(query({ data: [] }));
  render(<ExamplesPage />);
  expect(screen.getByText(words["examples.empty.title"])).toBeTruthy();
  expect(screen.getByText(words["examples.empty.body"])).toBeTruthy();
});

test("list: rows in the API's order, each linking to its page, and the latest-50 note", () => {
  api.useExamples.mockReturnValue(
    query({ data: [{ id: ID, name: "Newest", version: 2, access: { change: true, share: true } }, { id: "019b3a1e-0000-7000-8000-000000000000", name: "Older", version: 1, access: { change: true, share: true } }] }),
  );
  render(<ExamplesPage />);
  const links = screen.getAllByRole("link");
  expect(links.map((a) => a.textContent)).toEqual(["Newest", "Older"]);
  expect(links[0]?.getAttribute("href")).toBe(`/examples/${ID}`);
  expect(screen.getByText(words["examples.cap"])).toBeTruthy();
});

test("list: a 503 shows its message and Try again refetches", () => {
  api.useExamples.mockReturnValue(query({ isError: true, error: problem(503, "authz-unavailable", true) }));
  render(<ExamplesPage />);
  expect(screen.getByText(catalogue["authz-unavailable"]!.title)).toBeTruthy();
  expect(screen.getByText(catalogue["authz-unavailable"]!.body)).toBeTruthy();
  expect(screen.getByText("Code: authz-unavailable")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: words["action.retry"] }));
  expect(refetch).toHaveBeenCalledOnce();
});

test("list: a 500 with retryable false offers no retry", () => {
  api.useExamples.mockReturnValue(query({ isError: true, error: problem(500, "internal-error", false) }));
  render(<ExamplesPage />);
  expect(screen.getByText(catalogue["internal-error"]!.title)).toBeTruthy();
  expect(screen.queryByRole("button", { name: words["action.retry"] })).toBeNull();
});

test("detail: loading", () => {
  api.useExample.mockReturnValue(query({ isPending: true }));
  render(<ExamplePage id={ID} />);
  expect(screen.getByRole("status", { name: words["example.loading"] })).toBeTruthy();
});

test("detail: name as heading and version", () => {
  api.useExample.mockReturnValue(query({ data: { data: { id: ID, name: "First", version: 3, access: { change: true, share: true } }, etag: '"3"' } }));
  render(<ExamplePage id={ID} />);
  expect(api.useExample).toHaveBeenCalledWith(ID);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("First");
  expect(screen.getByText("Version 3")).toBeTruthy();
});

test.each([
  [400, "validation-failed"],
  [403, "forbidden"],
  [404, "not-found"],
])("detail: a %i on the read is the one not-available state, with no retry", (status, code) => {
  api.useExample.mockReturnValue(query({ isError: true, error: problem(status, code, false) }));
  render(<ExamplePage id={ID} />);
  const state = catalogue["not-found-or-no-access"]!;
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(state.title);
  expect(screen.getByText(state.body)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByRole("link", { name: words["action.to-list"] }).getAttribute("href")).toBe("/examples");
});

test("detail: a 503 shows its message and Try again refetches", () => {
  api.useExample.mockReturnValue(query({ isError: true, error: problem(503, "unavailable", true) }));
  render(<ExamplePage id={ID} />);
  expect(screen.getByText(catalogue.unavailable!.title)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: words["action.retry"] }));
  expect(refetch).toHaveBeenCalledOnce();
});

test("home: welcome, the link to Examples, and the can and cannot lists", async () => {
  const { Home } = await import("../src/routes/home");
  render(<Home />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words["home.heading"]);
  expect(screen.getByRole("link", { name: words["home.examples-link"] }).getAttribute("href")).toBe("/examples");
  for (const key of ["home.can.1", "home.can.2", "home.cannot.1"] as const) expect(screen.getByText(words[key])).toBeTruthy();
});
