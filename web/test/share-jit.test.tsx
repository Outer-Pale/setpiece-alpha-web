// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { ExamplePage } from "../src/examples/example-page";
import { shareWords } from "../src/messages/share-words";
import { fill, words } from "../src/messages/words";

// Independent checks for OP-441 (access-aware actions) with a fake fetch; the
// Share dialog has its own in test/share.test.tsx. An answer may be a function,
// so a test can hold a read open and look at the page before it arrives.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const ID = "019b3a1e-0000-7000-8000-000000000001";
const OWNER = { change: true, share: true };

type Answer = Response | Error | (() => Promise<Response>);
let answers: Answer[];
let requests: Request[];
let queryClient: QueryClient;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const read = (version: number, access: { change: boolean; share: boolean } = OWNER, name = "Plan") =>
  json(200, { id: ID, name, version, access }, { etag: `"${version}"` });
// A change answers without `access` (B5 is on reads only).
const changed = (version: number, name = "Plan") => json(200, { id: ID, name, version }, { etag: `"${version}"` });

beforeEach(() => {
  answers = [];
  requests = [];
  queryClient = createQueryClient({ retryDelay: () => 0 });
  vi.stubGlobal("fetch", async (request: Request) => {
    requests.push(request);
    const next = answers.shift();
    if (next === undefined) throw new Error("fake fetch: no answer left");
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next();
    return next;
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

const show = (ui: ReactNode) => render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const dialog = () => screen.getByRole("dialog");

async function openDetail(access = OWNER) {
  answers.push(read(1, access));
  show(<ExamplePage id={ID} />);
  await screen.findByRole("heading", { level: 1, name: "Plan" });
}

const ACTIONS = {
  rename: words["action.rename"],
  delete: words["action.delete"],
  share: shareWords["share.submit"],
};

test.each([
  { access: { change: true, share: false }, shown: ["rename", "delete"], hidden: ["share"] },
  { access: { change: false, share: true }, shown: ["share"], hidden: ["rename", "delete"] },
] as const)("mixed access $access: each action follows its own flag, and the page says Owner", async ({ access, shown, hidden }) => {
  await openDetail(access);
  expect(screen.getByText(words["access.owner"])).toBeTruthy();
  for (const k of shown) expect(screen.getByRole("button", { name: ACTIONS[k] })).toBeTruthy();
  for (const k of hidden) expect(screen.queryByRole("button", { name: ACTIONS[k] })).toBeNull();
});

test("after a rename whose answer has no access, the page keeps Owner and its actions until the read comes back", async () => {
  await openDetail();
  press(words["action.rename"]);
  const field = within(dialog()).getByRole("textbox");
  fireEvent.change(field, { target: { value: "Plan B" } });
  let release!: (r: Response) => void;
  const held = new Promise<Response>((resolve) => (release = resolve));
  answers.push(changed(2, "Plan B"), () => held);
  fireEvent.click(within(dialog()).getByRole("button", { name: words["action.save"] }));
  // The dialog closes only once the refetch settles (afterChange awaits it), so
  // the page sits behind the open dialog here: look past aria-hidden.
  await screen.findByRole("heading", { level: 1, name: "Plan B", hidden: true });
  // The refetch is still held: what shows comes from the change answer plus the cached access.
  expect(screen.getByText(fill(words["example.version"], { version: 2 }))).toBeTruthy();
  expect(screen.getByText(words["access.owner"])).toBeTruthy();
  for (const name of Object.values(ACTIONS)) expect(screen.getByRole("button", { name, hidden: true })).toBeTruthy();
  release(read(2, OWNER, "Plan B"));
  await waitFor(() => expect(requests.filter((r) => r.method === "GET")).toHaveLength(2));
  expect(screen.getByText(words["access.owner"])).toBeTruthy();
});
