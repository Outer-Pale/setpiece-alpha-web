// @vitest-environment happy-dom
import { act, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { conflictWords } from "../src/messages/conflict-words";
import { shareWords } from "../src/messages/share-words";
import { fill } from "../src/messages/words";
import {
  always, BOB, CAROL, choose, dialog, headers, ID, inDialog, json, openDialog, openShare, pressInDialog, problem, remove, removeButton, search,
  setpiece, shareWith, type,
} from "./fixtures/share-dialog";

// Independent checks of the Share dialog (design/share-by-name.md, plan 2.11): races, paging, focus and versions.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

let app: ReturnType<typeof setpiece>;
beforeEach(() => (app = setpiece()));
afterEach(() => app.stop());

const bob = "Bob Example";
const carol = "Carol Jones";
const done = (person: string) => fill(shareWords["share.done"], { person });
const gone = (person: string) => fill(shareWords["unshare.done"], { person });
const unfinished = (person: string) => fill(shareWords["unshare.failed"], { person });
const text = (value: string) => within(dialog()).queryByText(value, { exact: false });
const find = (value: string) => within(dialog()).findByText(value, { exact: false });
const rows = () => within(within(dialog()).getByRole("region", { name: shareWords["holders.heading"] })).queryAllByRole("listitem").map((row) => row.textContent);
const viewer = (user: string) => app.state.holders.push({ user, relation: "viewer" });
const unavailable = () => problem(503, "unavailable", true);
const idle = () => waitFor(() => expect(app.queryClient.isFetching() + app.queryClient.isMutating()).toBe(0));
/** Lets React show what the last answers brought. */
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

test("a share that worked still says so in the open dialog when reading the example again fails", async () => {
  await openDialog(app.queryClient);
  await choose("bob", /Bob/);
  app.once("example", ...always(unavailable));
  pressInDialog(shareWords["share.submit"]);
  await waitFor(() => expect(app.sent("example")).toHaveLength(5));
  await idle();
  await settle();
  expect(app.state.holders.map((h) => h.user)).toContain(BOB);
  expect(screen.queryByRole("dialog", { name: shareWords["share.heading"] })).not.toBeNull();
  expect(text(done(bob))).toBeTruthy();
});

test("a removal in flight still shows as busy when the dialog is opened again and the list has already lost the person", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  const release = app.hold("unshare");
  await remove(bob);
  await waitFor(() => expect(app.sent("unshare")).toHaveLength(1));
  pressInDialog(shareWords["share.close"]);
  app.state.holders.pop(); // Permissions has recorded the removal; the change hasn't answered.
  openShare();
  await waitFor(() => expect(app.sent("holders")).toHaveLength(2));
  await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
  await settle();
  expect(within(dialog()).queryAllByText(shareWords["unshare.busy"])).not.toHaveLength(0);
  app.state.version = 2;
  release(json(200, { id: ID, name: "Plan", version: 2 }, { etag: '"2"' }));
  expect(await find(gone(bob))).toBeTruthy();
});

test("asking about one person puts the focus on Keep access, although another question was kept before and is open", async () => {
  viewer(BOB);
  viewer(CAROL);
  await openDialog(app.queryClient);
  pressInDialog(removeButton(carol));
  pressInDialog(shareWords["unshare.keep"]);
  pressInDialog(removeButton(carol));
  pressInDialog(removeButton(bob));
  const ask = within(dialog()).getByRole("group", { name: fill(shareWords["unshare.ask"], { person: bob }) });
  expect(document.activeElement).toBe(within(ask).getByRole("button", { name: shareWords["unshare.keep"] }));
});

test("a list that loads again does not take the focus from someone typing a name", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  pressInDialog(removeButton(bob));
  pressInDialog(shareWords["unshare.keep"]);
  await choose("carol", /Carol/);
  app.once("holders", ...always(unavailable));
  pressInDialog(shareWords["share.submit"]);
  await find(done(carol));
  await find(shareWords["holders.failed.title"]);
  const release = app.hold("holders");
  pressInDialog(shareWords["share.retry"]);
  await waitFor(() => expect(app.sent("holders")).toHaveLength(6));
  act(() => search().focus());
  type("ali");
  release(json(200, { items: app.state.holders }));
  await waitFor(() => expect(rows()).toHaveLength(3));
  expect(inDialog(removeButton(bob))).toBeTruthy();
  expect(document.activeElement).toBe(search());
});

test("a second page of who has access that fails is a failed list, and Retry shows both pages", async () => {
  viewer(BOB);
  viewer(CAROL);
  const page1 = () => json(200, { items: app.state.holders.slice(0, 2), nextPageToken: "p2" });
  app.once("holders", page1(), problem(403, "forbidden"));
  await openDialog(app.queryClient);
  expect(await find(shareWords["holders.failed.title"])).toBeTruthy();
  expect(rows()).toEqual([]);
  app.once("holders", page1(), json(200, { items: app.state.holders.slice(2) }));
  pressInDialog(shareWords["share.retry"]);
  await waitFor(() => expect(rows()).toHaveLength(3));
  expect(inDialog(removeButton(bob))).toBeTruthy();
  expect(inDialog(removeButton(carol))).toBeTruthy();
  expect(text(shareWords["holders.more"])).toBeNull();
  expect(app.sent("holders").map((r) => new URL(r.url).searchParams.get("pageToken"))).toEqual([null, "p2", null, "p2"]);
});

test("someone chosen while another share is in flight stays chosen, and goes with the version it answered", async () => {
  await openDialog(app.queryClient);
  await choose("bob", /Bob/);
  const release = app.hold("share");
  pressInDialog(shareWords["share.submit"]);
  await within(dialog()).findByRole("button", { name: shareWords["share.busy"] });
  await choose("carol", /Carol/);
  viewer(BOB);
  app.state.version = 2;
  release(json(200, { id: ID, name: "Plan", version: 2 }, { etag: '"2"' }));
  await find(done(bob));
  expect(search().value).toBe(carol);
  pressInDialog(shareWords["share.submit"]);
  await find(done(carol));
  expect(search().value).toBe("");
  expect(headers(app.sent("share"), "if-match")).toEqual(['"1"', '"2"']);
  expect(await app.sent("share")[1]!.clone().json()).toEqual({ user: CAROL });
});

test("a row kept after a removal that timed out outlasts another person's removal, and goes with its own", async () => {
  viewer(CAROL);
  viewer(BOB);
  await openDialog(app.queryClient);
  app.once("unshare", problem(504, "deadline-exceeded"));
  app.state.holders.pop(); // The list has lost Bob, though his removal didn't finish.
  await remove(bob);
  await find(unfinished(bob));
  await remove(carol);
  await find(gone(carol));
  expect(text(unfinished(bob))).toBeNull();
  await idle();
  await waitFor(() => expect(rows()).toHaveLength(2));
  expect(inDialog(removeButton(bob))).toBeTruthy();
  expect(text(shareWords["holders.none"])).toBeNull();
  await remove(bob);
  await find(gone(bob));
  await waitFor(() => expect(rows()).toHaveLength(1));
  expect(text(shareWords["holders.none"])).toBeTruthy();
  expect(headers(app.sent("unshare"), "if-match")).toEqual(['"1"', '"1"', '"2"']);
});

test("Share anyway that is stale again asks again, and a retry of the last one keeps its key and version", async () => {
  await openDialog(app.queryClient);
  app.state.version = 2;
  await shareWith("bob", /Bob/);
  await find(conflictWords["conflict.heading"]);
  await idle();
  app.state.version = 3;
  pressInDialog(conflictWords["conflict.shareAnyway"]);
  await waitFor(() => expect(app.sent("example")).toHaveLength(3));
  await idle();
  await settle();
  expect(text(conflictWords["conflict.heading"])).toBeTruthy();
  expect(search().value).toBe(bob);
  app.once("share", ...always(unavailable));
  pressInDialog(conflictWords["conflict.shareAnyway"]);
  await within(dialog()).findByRole("button", { name: shareWords["share.retry"] });
  pressInDialog(shareWords["share.retry"]);
  await find(done(bob));
  expect(headers(app.sent("share"), "if-match")).toEqual(['"1"', '"2"', ...Array<string>(5).fill('"3"')]);
  const keys = headers(app.sent("share"), "idempotency-key");
  expect(new Set(keys).size).toBe(3);
  expect(new Set(keys.slice(2)).size).toBe(1);
});
