// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { conflictWords as cw } from "../src/messages/conflict-words";
import { shareWords } from "../src/messages/share-words";
import { fill } from "../src/messages/words";
import { BOB, dialog, headers, openDialog, pressInDialog, problem, remove, search, setpiece, shareWith } from "./fixtures/share-dialog";

// The edit-conflict flow inside the Share dialog (design/flow-conflict.md C4 to C7; design/share-by-name.md N16,
// N17, L14).
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

let app: ReturnType<typeof setpiece>;
beforeEach(() => (app = setpiece()));
afterEach(() => app.stop());

const bob = "Bob Example";
const change = {
  share: () => shareWith("bob", /Bob/),
  unshare: () => remove(bob),
};
async function open(which: "share" | "unshare") {
  if (which === "unshare") app.state.holders.push({ user: BOB, relation: "viewer" });
  await openDialog(app.queryClient);
}

test.each([
  ["C4", "share", cw["conflict.body.share"], cw["conflict.shareAnyway"], shareWords["share.done"]],
  ["C5", "unshare", cw["conflict.body.unshare"], cw["conflict.removeAnyway"], shareWords["unshare.done"]],
] as const)("%s %s: the anyway button sends the refetched ETag with a new key", async (_, which, body, anyway, done) => {
  await open(which);
  app.state.version = 2;
  await change[which]();
  await within(dialog()).findByText(fill(body, { id: bob }));
  expect(within(dialog()).getByRole("alert").textContent).toContain(cw["conflict.heading"]);
  if (which === "share") expect(search().value).toBe(bob);
  pressInDialog(anyway);
  await within(dialog()).findByText(fill(done, { person: bob }), { exact: false });
  expect(within(dialog()).queryByText(cw["conflict.heading"])).toBeNull();
  expect(headers(app.sent(which), "if-match")).toEqual(['"1"', '"2"']);
  expect(new Set(headers(app.sent(which), "idempotency-key")).size).toBe(2);
});

test("C5: Cancel after a stale removal sends nothing and leaves the dialog open", async () => {
  await open("unshare");
  app.state.version = 2;
  await remove(bob);
  await within(dialog()).findByText(cw["conflict.heading"]);
  pressInDialog(cw["conflict.cancel"]);
  expect(within(dialog()).queryByText(cw["conflict.heading"])).toBeNull();
  expect(app.sent("unshare")).toHaveLength(1);
});

test.each(["share", "unshare"] as const)("C6 %s: the read after the 412 finds no example: Deleted", async (which) => {
  await open(which);
  app.state.version = 2;
  app.once("example", problem(404, "not-found"));
  app.once("holders", problem(404, "not-found"));
  await change[which]();
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
});

test.each(["share", "unshare"] as const)("C7 %s: the change finds no example: Deleted, though the list finds none either", async (which) => {
  await open(which);
  app.once(which, problem(404, "not-found"));
  app.once("holders", problem(404, "not-found"));
  await change[which]();
  await screen.findByRole("heading", { level: 1, name: cw["deleted.heading"] });
  await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
  expect(screen.getByRole("heading", { level: 1, name: cw["deleted.heading"] })).toBeTruthy();
});
