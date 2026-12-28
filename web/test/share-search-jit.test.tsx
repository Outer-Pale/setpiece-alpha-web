// @vitest-environment happy-dom
import { waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { shareWords } from "../src/messages/share-words";
import { fill } from "../src/messages/words";
import { always, BOB, choose, dialog, openDialog, pressInDialog, problem, search, setpiece, type } from "./fixtures/share-dialog";

// Independent check (jit, plan 3.12) that the Share dialog searches as before, now that its search is shared with Transfer.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

let app: ReturnType<typeof setpiece>;
beforeEach(() => (app = setpiece()));
afterEach(() => app.stop());

test("jit share-search: with no list of who has access, only the owner can't be chosen; a choice puts the focus in the field and can be shared", async () => {
  app.state.holders.push({ user: BOB, relation: "viewer" });
  app.once("holders", ...always(() => problem(503, "unavailable", true)));
  await openDialog(app.queryClient);
  await within(dialog()).findByText(shareWords["holders.failed.title"]);
  type("example");
  // N6: the signed-in owner is known even with no list.
  expect(await within(dialog()).findByText(shareWords["share.results.you"])).toBeTruthy();
  expect(within(dialog()).queryByRole("button", { name: /^Alice/ })).toBeNull();
  expect(within(dialog()).queryByText(shareWords["share.results.has-access"])).toBeNull();
  expect(within(dialog()).getByRole("button", { name: /^Bob/ })).toBeTruthy();
  await choose("carol", /^Carol/);
  expect(document.activeElement).toBe(search());
  expect(search().readOnly).toBe(false);
  pressInDialog(shareWords["share.submit"]);
  await waitFor(() => expect(within(dialog()).queryByText(fill(shareWords["share.done"], { person: "Carol Jones" }), { exact: false })).not.toBeNull());
  expect(search().value).toBe("");
  expect(app.sent("share")).toHaveLength(1);
});
