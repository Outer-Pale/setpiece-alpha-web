// @vitest-environment happy-dom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MAX_PAGES } from "../src/api/hooks";
import { catalogue } from "../src/messages/catalogue";
import { conflictWords } from "../src/messages/conflict-words";
import { shareWords } from "../src/messages/share-words";
import { fill, words } from "../src/messages/words";
import {
  ALICE, always, BOB, CAROL, choose, dialog, headers, ID, inDialog, json, openDialog, openPage, openShare, pressInDialog, problem, remove,
  removeButton, search, setpiece, shareWith, type,
} from "./fixtures/share-dialog";

// The Share dialog (design/share-by-name.md, plan 2.11), state by state, through the real API layer and retry
// policy, so the keys and headers checked are the ones really sent.
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

let app: ReturnType<typeof setpiece>;
beforeEach(() => (app = setpiece()));
afterEach(() => app.stop());

const bob = "Bob Example";
const done = (person: string) => fill(shareWords["share.done"], { person });
const gone = (person: string) => fill(shareWords["unshare.done"], { person });
const unfinished = (person: string) => fill(shareWords["unshare.failed"], { person });
const text = (value: string) => within(dialog()).queryByText(value, { exact: false });
const find = (value: string) => within(dialog()).findByText(value, { exact: false });
const rows = () => within(within(dialog()).getByRole("region", { name: shareWords["holders.heading"] })).queryAllByRole("listitem").map((row) => row.textContent);
const viewer = (user: string) => app.state.holders.push({ user, relation: "viewer" });
const unavailable = () => problem(503, "authz-unavailable", true);

test("viewer: no Share, Rename or Delete in the DOM (A4)", async () => {
  app.state.access = { change: false, share: false };
  await openPage(app.queryClient);
  expect(screen.getByText(words["access.viewer"])).toBeTruthy();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
});

test("owner: one Share button, and no Remove access button; names and list are read only when it is pressed", async () => {
  await openPage(app.queryClient);
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([words["action.rename"], words["action.delete"], shareWords["share.submit"]]);
  expect(app.sent("people")).toHaveLength(0);
  expect(app.sent("holders")).toHaveLength(0);
});

test("N1, L3: the heading, the field with its hint, and only the owner in the list", async () => {
  await openDialog(app.queryClient);
  expect(search().getAttribute("aria-describedby")).toContain(within(dialog()).getByText(shareWords["share.search.hint"]).id);
  expect(rows()).toEqual([`Alice Example (you)alice@example.test${words["access.owner"]}`]);
  expect(text(shareWords["holders.none"])).toBeTruthy();
});

test("L1: ids never show before the names answer", async () => {
  viewer(BOB);
  const names = app.hold("people");
  await openPage(app.queryClient);
  openShare();
  await waitFor(() => expect(app.sent("holders")).toHaveLength(1));
  expect(await find(shareWords["holders.loading"])).toBeTruthy();
  expect(text(BOB)).toBeNull();
  type("bo");
  expect(text(shareWords["share.search.loading"])).toBeTruthy();
  names(json(200, { items: app.state.people }));
  await waitFor(() => expect(rows()).toHaveLength(2));
});

test.each([
  ["bob", bob],
  ["  EXAMPLE bo ", bob],
  ["jones", "Carol Jones"],
  ["carol@", "Carol Jones"],
  ["zoe", "Zoë Ångström"],
])("N3: %j finds %s, and the count is announced", async (typed, name) => {
  app.state.people.push({ id: "z", name: "Zoë Ångström" });
  await openDialog(app.queryClient);
  type(typed);
  expect(within(dialog()).getByRole("button", { name: new RegExp(name) })).toBeTruthy();
  expect(text(shareWords["share.results.one"])).toBeTruthy();
});

test("N4: more matches than fit show the first ones, the full count and a request for more of the name", async () => {
  for (let n = 0; n < 9; n++) app.state.people.push({ id: `sam-${n}`, name: `Sam ${n}` });
  await openDialog(app.queryClient);
  type("sam");
  expect(within(dialog()).getAllByRole("button", { name: /^Sam/ })).toHaveLength(6);
  expect(text(fill(shareWords["share.results.many"], { count: 9 }))).toBeTruthy();
  expect(text(shareWords["share.results.more"])).toBeTruthy();
});

test("N5: nobody matches", async () => {
  await openDialog(app.queryClient);
  type(" mallory ");
  expect(text(fill(shareWords["share.none.title"], { query: "mallory" }))).toBeTruthy();
  expect(text(shareWords["share.none.body"])).toBeTruthy();
});

test("N6: the owner and people who already have access are named but can't be chosen", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  type("example");
  const results = within(dialog()).getAllByRole("list")[0]!;
  expect(within(results).queryAllByRole("button")).toHaveLength(0);
  expect(within(results).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
    `Alice Examplealice@example.test${shareWords["share.results.you"]}`,
    `Bob Examplebob@example.test${shareWords["share.results.has-access"]}`,
  ]);
});

test("names: two people with one name are told apart, and someone with no name shows by email, or by id", async () => {
  app.state.people.push({ id: "bob-2", name: bob }, { id: "no-name", email: "post@example.test" }, { id: "no-nothing" });
  for (const user of [BOB, "bob-2", "no-name", "no-nothing"]) viewer(user);
  await openDialog(app.queryClient);
  expect(rows().slice(1).map((row) => row!.replace(/ViewerRemove$/, ""))).toEqual([
    "Bob Example (bob-2)bob-2",
    "Bob Example (bob@example.test)bob@example.test",
    "no-nothing",
    "post@example.test",
  ]);
  expect(inDialog(removeButton("Bob Example (bob@example.test)"))).toBeTruthy();
});

test("N7, L5: names that can't load are never 'nobody found'; ids show in the list, removing works, and Retry reads the names again", async () => {
  viewer(BOB);
  app.once("people", ...always(() => problem(503, "unavailable", true)));
  await openDialog(app.queryClient);
  expect(await within(dialog()).findByText(shareWords["share.names-failed.title"])).toBeTruthy();
  type("bob");
  expect(text("Nobody found")).toBeNull();
  expect(text(shareWords["holders.ids"])).toBeTruthy();
  expect(rows()[0]).toBe(`${ALICE} (you)${words["access.owner"]}`);
  await remove(BOB);
  expect(await find(gone(BOB))).toBeTruthy();
  pressInDialog(shareWords["share.retry"]);
  expect(await within(dialog()).findByRole("button", { name: new RegExp(bob) })).toBeTruthy();
  expect(within(dialog()).queryByText(shareWords["share.names-failed.title"])).toBeNull();
  expect(text(gone(bob))).toBeTruthy();
});

test("names: every page is read before anyone is called missing", async () => {
  app.once("people", json(200, { items: app.state.people.slice(0, 1), nextPageToken: "p2" }), json(200, { items: app.state.people.slice(1) }));
  await openDialog(app.queryClient);
  type("carol");
  expect(within(dialog()).getByRole("button", { name: /Carol/ })).toBeTruthy();
  const [first, second] = app.sent("people").map((r) => new URL(r.url).searchParams);
  expect([first!.get("pageSize"), first!.get("pageToken"), second!.get("pageToken")]).toEqual(["500", null, "p2"]);
});

test("names cut short: an unknown id is not 'not a colleague', and no match is not 'nobody'", async () => {
  viewer("stranger");
  app.once("people", ...Array.from({ length: MAX_PAGES }, (_, n) => json(200, { items: n ? [] : app.state.people, nextPageToken: "more" })));
  await openDialog(app.queryClient);
  expect(text(shareWords["holders.inactive"])).toBeNull();
  expect(text(shareWords["holders.ids"])).toBeTruthy();
  type("mallory");
  expect(text("Nobody found")).toBeNull();
  expect(text(shareWords["share.results.more"])).toBeTruthy();
});

test("N8, N9: Share with nobody chosen sends nothing; a choice fills the field, and changing the text clears it", async () => {
  await openDialog(app.queryClient);
  type("bob");
  pressInDialog(shareWords["share.submit"]);
  const error = await find(shareWords["share.choose"]);
  expect(error.getAttribute("aria-live")).toBe("polite");
  await choose("bob", /Bob/);
  expect(search().value).toBe(bob);
  expect(document.activeElement).toBe(search());
  expect(text(shareWords["share.choose"])).toBeNull();
  type("Bob Exampl");
  pressInDialog(shareWords["share.submit"]);
  expect(await find(shareWords["share.choose"])).toBeTruthy();
  expect(app.sent("share")).toHaveLength(0);
});

test("N10, N11: sharing is busy, then says so, empties the field, moves the version and lists the person; the dialog stays", async () => {
  await openDialog(app.queryClient);
  await choose("bob", /Bob/);
  const release = app.hold("share");
  pressInDialog(shareWords["share.submit"]);
  const busy = await within(dialog()).findByRole("button", { name: shareWords["share.busy"] });
  fireEvent.click(busy);
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  app.state.version = 2;
  viewer(BOB);
  release(json(200, { id: ID, name: "Plan", version: 2 }, { etag: '"2"' }));
  expect(await find(done(bob))).toBeTruthy();
  expect(search().value).toBe("");
  await waitFor(() => expect(rows()[1]).toBe("Bob Examplebob@example.testViewerRemove"));
  expect(text(shareWords["share.done.later"])).toBeNull();
  expect(screen.getByText(fill(words["example.version"], { version: 2 }))).toBeTruthy();
  const [post, ...more] = app.sent("share");
  expect(more).toHaveLength(0);
  expect(await post!.clone().json()).toEqual({ user: BOB });
  expect(post!.headers.get("if-match")).toBe('"1"');
  expect(post!.headers.get("idempotency-key")).toBeTruthy();
});

test("a second change goes with the version and a key of its own, so it isn't a conflict", async () => {
  await openDialog(app.queryClient);
  await shareWith("bob", /Bob/);
  await find(done(bob));
  await shareWith("carol", /Carol/);
  await find(done("Carol Jones"));
  expect(text(done(bob))).toBeNull();
  await remove(bob);
  await find(gone(bob));
  expect(text(done("Carol Jones"))).toBeNull();
  const changes = [...app.sent("share"), ...app.sent("unshare")];
  expect(headers(changes, "if-match")).toEqual(['"1"', '"2"', '"3"']);
  expect(new Set(headers(changes, "idempotency-key")).size).toBe(3);
});

test("N12: shared but not in the reloaded list says so, until a loaded list has them", async () => {
  await openDialog(app.queryClient);
  await choose("bob", /Bob/);
  app.once("holders", json(200, { items: app.state.holders.slice() }));
  pressInDialog(shareWords["share.submit"]);
  expect(await find(`${done(bob)} ${shareWords["share.done.later"]}`)).toBeTruthy();
  await app.queryClient.refetchQueries({ queryKey: ["example-holders", ID] });
  await waitFor(() => expect(text(shareWords["share.done.later"])).toBeNull());
  expect(text(done(bob))).toBeTruthy();
});

test("N13: a refused person: the flow's words, no Retry, and the choice is cleared", async () => {
  await openDialog(app.queryClient);
  app.once("share", problem(400, "validation-failed", false, { errors: [{ pointer: "/user", detail: "not an active colleague" }] }));
  await shareWith("bob", /Bob/);
  expect(await find(fill(shareWords["share.refused.title"], { person: bob }))).toBeTruthy();
  expect(text(shareWords["share.refused.body"])).toBeTruthy();
  expect(text(fill(words["details.code"], { code: "validation-failed" }))).toBeTruthy();
  expect(within(dialog()).queryByRole("button", { name: shareWords["share.retry"] })).toBeNull();
  expect(search().value).toBe("");
});

test("N14: a share that can't be checked keeps the choice, and Retry sends the same key and If-Match", async () => {
  await openDialog(app.queryClient);
  app.once("share", ...always(() => problem(503, "unavailable", true)));
  await shareWith("bob", /Bob/);
  expect(await find(catalogue["unavailable"]!.title)).toBeTruthy();
  expect(search().value).toBe(bob);
  pressInDialog(shareWords["share.retry"]);
  await find(done(bob));
  expect(text(catalogue["unavailable"]!.title)).toBeNull();
  expect(app.sent("share")).toHaveLength(5);
  expect(new Set(headers(app.sent("share"), "idempotency-key")).size).toBe(1);
  expect(new Set(headers(app.sent("share"), "if-match"))).toEqual(new Set(['"1"']));
});

test("N14: the failure is Bob's: with Carol chosen it is out of sight, and hers is a new key", async () => {
  await openDialog(app.queryClient);
  app.once("share", ...always(unavailable));
  await shareWith("bob", /Bob/);
  await find(catalogue["authz-unavailable"]!.title);
  await choose("carol", /Carol/);
  expect(text(catalogue["authz-unavailable"]!.title)).toBeNull();
  pressInDialog(shareWords["share.submit"]);
  await find(done("Carol Jones"));
  const keys = headers(app.sent("share"), "idempotency-key");
  expect(keys[4]).not.toBe(keys[0]);
});

test("N15: out of time has no Retry; Share again uses the same key", async () => {
  await openDialog(app.queryClient);
  app.once("share", problem(504, "deadline-exceeded"));
  await shareWith("bob", /Bob/);
  expect(await find(catalogue["deadline-exceeded"]!.body)).toBeTruthy();
  expect(within(dialog()).queryByRole("button", { name: shareWords["share.retry"] })).toBeNull();
  expect(app.sent("holders").length).toBeGreaterThan(1);
  pressInDialog(shareWords["share.submit"]);
  await find(done(bob));
  expect(new Set(headers(app.sent("share"), "idempotency-key")).size).toBe(1);
});

test("a twin still running (409) stays busy and is sent again with the same key", async () => {
  await openDialog(app.queryClient);
  app.once("share", problem(409, "idempotency-in-progress", true));
  await shareWith("bob", /Bob/);
  await find(done(bob));
  expect(app.sent("share")).toHaveLength(2);
  expect(new Set(headers(app.sent("share"), "idempotency-key")).size).toBe(1);
});

test("N18: a list that finds no example turns the page into Example not available", async () => {
  await openPage(app.queryClient);
  app.once("holders", problem(404, "not-found"));
  openShare();
  await screen.findByRole("heading", { level: 1, name: catalogue["not-found-or-no-access"]!.title });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each([
  ["a failure", unavailable],
  ["a 403", () => problem(403, "forbidden")],
])("L4: %s says the list can't be loaded, never that nobody has access; sharing still works, and Retry reads it again", async (_, make) => {
  viewer(CAROL);
  app.once("holders", ...(make().status === 503 ? always(make) : [make(), make()]));
  if (make().status === 503) app.once("holders", ...always(make));
  await openDialog(app.queryClient);
  expect(await find(shareWords["holders.failed.title"])).toBeTruthy();
  expect(text(shareWords["holders.none"])).toBeNull();
  expect(rows()).toEqual([]);
  await shareWith("bob", /Bob/);
  await find(done(bob));
  await find(shareWords["holders.failed.title"]);
  expect(text(shareWords["share.done.later"])).toBeNull();
  pressInDialog(shareWords["share.retry"]);
  await waitFor(() => expect(rows()).toHaveLength(3));
});

test("L4: a reload that fails replaces the old rows, and the message about the share stays", async () => {
  viewer(CAROL);
  await openDialog(app.queryClient);
  expect(rows()).toHaveLength(2);
  await choose("bob", /Bob/);
  app.once("holders", ...always(unavailable));
  pressInDialog(shareWords["share.submit"]);
  await find(shareWords["holders.failed.title"]);
  expect(rows()).toEqual([]);
  expect(await find(done(bob))).toBeTruthy();
});

test("L6: someone who isn't an active colleague shows by id and can be removed", async () => {
  viewer("made-up");
  await openDialog(app.queryClient);
  expect(rows()[1]).toBe(`made-up${shareWords["holders.inactive"]}ViewerRemove`);
  await remove("made-up");
  expect(await find(gone("made-up"))).toBeTruthy();
});

test("L7: a list cut short says more people have access, never nobody else", async () => {
  app.once("holders", ...Array.from({ length: MAX_PAGES }, (_, n) => json(200, { items: n ? [] : app.state.holders, nextPageToken: "more" })));
  await openDialog(app.queryClient);
  expect(text(shareWords["holders.more"])).toBeTruthy();
  expect(text(shareWords["holders.none"])).toBeNull();
});

test("an owner who shared with themselves is listed once, as the owner", async () => {
  viewer(ALICE);
  await openDialog(app.queryClient);
  expect(rows()).toHaveLength(1);
  expect(text(shareWords["holders.none"])).toBeTruthy();
});

test("L8, L9, L10: Remove asks first, Keep access sends nothing, and Remove access removes", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  pressInDialog(removeButton(bob));
  const ask = within(dialog()).getByRole("group", { name: fill(shareWords["unshare.ask"], { person: bob }) });
  expect(document.activeElement).toBe(within(ask).getByRole("button", { name: shareWords["unshare.keep"] }));
  pressInDialog(shareWords["unshare.keep"]);
  expect(document.activeElement).toBe(inDialog(removeButton(bob)));
  expect(app.sent("unshare")).toHaveLength(0);

  const release = app.hold("unshare");
  await remove(bob);
  const busy = await within(dialog()).findByRole("button", { name: shareWords["unshare.busy"] });
  fireEvent.click(busy);
  await choose("carol", /Carol/);
  pressInDialog(shareWords["share.submit"]);
  expect(app.sent("share")).toHaveLength(0);
  app.state.holders.pop();
  app.state.version = 2;
  release(json(200, { id: ID, name: "Plan", version: 2 }, { etag: '"2"' }));
  expect(await find(gone(bob))).toBeTruthy();
  await waitFor(() => expect(rows()).toHaveLength(1));
  expect(document.activeElement?.textContent).toBe(shareWords["holders.heading"]);
  const [sent, ...more] = app.sent("unshare");
  expect(more).toHaveLength(0);
  expect(sent!.url).toContain(`/v1/examples/${ID}/viewers/${BOB}`);
  expect(sent!.headers.get("if-match")).toBe('"1"');
});

test("L11: a failed removal claims nothing, keeps the row even when the list has lost them and the dialog was closed, and Retry sends the same key", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  app.once("unshare", ...always(unavailable));
  app.state.holders.pop(); // The answer was lost, so nothing says whether he still has access.
  await remove(bob);
  expect(await find(unfinished(bob))).toBeTruthy();
  expect(text(catalogue["authz-unavailable"]!.title)).toBeNull();
  await waitFor(() => expect(app.sent("holders")).toHaveLength(2));
  expect(rows()).toHaveLength(2);
  expect(text(shareWords["holders.none"])).toBeNull();
  // N6: they may have lost access, so they can be shared with again.
  type("bob");
  expect(within(dialog()).getByRole("button", { name: /^Bob/ })).toBeTruthy();

  pressInDialog(shareWords["share.close"]);
  openShare();
  await waitFor(() => expect(rows()).toHaveLength(2));
  app.once("unshare", ...always(unavailable));
  await remove(bob);
  await find(unfinished(bob));
  pressInDialog(shareWords["share.retry"]);
  expect(await find(gone(bob))).toBeTruthy();
  await waitFor(() => expect(rows()).toHaveLength(1));
  expect(new Set(headers(app.sent("unshare").slice(4), "idempotency-key")).size).toBe(1);
  expect(new Set(headers(app.sent("unshare"), "if-match"))).toEqual(new Set(['"1"']));
});

test("a kept row goes once a share with them worked and the list shows them again", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  app.once("unshare", ...always(unavailable));
  app.state.holders.pop();
  await remove(bob);
  await find(unfinished(bob));
  await shareWith("bob", /^Bob/);
  await find(done(bob));
  expect(text(unfinished(bob))).toBeNull();
  await waitFor(() => expect(rows()).toHaveLength(2));
  // Someone else removes him: with no failed removal left, the list alone decides.
  app.state.holders = app.state.holders.filter((h) => h.user !== BOB);
  await app.queryClient.refetchQueries({ queryKey: ["example-holders", ID] });
  await waitFor(() => expect(rows()).toHaveLength(1));
});

test("L12: a removal out of time shows the same words with no Retry; Remove again sends the same key and If-Match", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  app.once("unshare", problem(504, "deadline-exceeded"));
  await remove(bob);
  expect(await find(unfinished(bob))).toBeTruthy();
  expect(within(dialog()).queryByRole("button", { name: shareWords["share.retry"] })).toBeNull();
  await remove(bob);
  await find(gone(bob));
  expect(new Set(headers(app.sent("unshare"), "idempotency-key")).size).toBe(1);
  expect(new Set(headers(app.sent("unshare"), "if-match")).size).toBe(1);
});

test("L13: a refused removal shows its catalogue row, not the flow's words", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  app.once("unshare", problem(403, "revoke-refused"));
  await remove(bob);
  expect(await find(catalogue["revoke-refused"]!.title)).toBeTruthy();
  expect(text(unfinished(bob))).toBeNull();
  expect(app.sent("unshare")).toHaveLength(1);
});

test("closed while saving: the change goes on, shows as busy when opened again, and the next one is sent", async () => {
  await openDialog(app.queryClient);
  await choose("bob", /Bob/);
  const release = app.hold("share");
  pressInDialog(shareWords["share.submit"]);
  await waitFor(() => expect(app.sent("share")).toHaveLength(1));
  pressInDialog(shareWords["share.close"]);
  expect(screen.queryByRole("dialog")).toBeNull();
  openShare();
  expect(inDialog(shareWords["share.busy"])).toBeTruthy();
  app.state.version = 2;
  release(json(200, { id: ID, name: "Plan", version: 2 }, { etag: '"2"' }));
  await find(done(bob));
  await shareWith("carol", /Carol/);
  await find(done("Carol Jones"));
  expect(headers(app.sent("share"), "if-match")).toEqual(['"1"', '"2"']);
});

test("closed while removing, and the removal fails: the row is still kept", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  const release = app.hold("unshare");
  await remove(bob);
  pressInDialog(shareWords["share.close"]);
  app.state.holders.pop();
  release(problem(504, "deadline-exceeded"));
  await waitFor(() => expect(app.queryClient.isMutating()).toBe(0));
  openShare();
  await waitFor(() => expect(rows()).toHaveLength(2));
});

test("opened again, the list is loading until it answers: the last opening's list never shows", async () => {
  await openDialog(app.queryClient);
  expect(text(shareWords["holders.none"])).toBeTruthy();
  pressInDialog(shareWords["share.close"]);
  viewer(BOB); // Shared from another tab.
  const release = app.hold("holders");
  await new Promise((resolve) => setTimeout(resolve, 10));
  openShare();
  await waitFor(() => expect(app.sent("holders")).toHaveLength(2));
  expect(text(shareWords["holders.loading"])).toBeTruthy();
  expect(text(shareWords["holders.none"])).toBeNull();
  release(json(200, { items: app.state.holders }));
  await waitFor(() => expect(rows()).toHaveLength(2));
});

test("the example's own read failing while a removal is in flight keeps the dialog, its message and the kept row", async () => {
  viewer(BOB);
  await openDialog(app.queryClient);
  const release = app.hold("unshare");
  await remove(bob);
  app.once("example", ...always(unavailable));
  await app.queryClient.refetchQueries({ queryKey: ["examples", "detail", ID] });
  app.state.holders.pop();
  release(problem(504, "deadline-exceeded"));
  expect(await find(unfinished(bob))).toBeTruthy();
  await waitFor(() => expect(rows()).toHaveLength(2));
});

test("a question left open, or a removal in flight, doesn't take the focus from the search field when the list shows again", async () => {
  viewer(BOB);
  app.once("people", ...always(() => problem(503, "unavailable", true)));
  await openDialog(app.queryClient);
  pressInDialog(removeButton(BOB));
  expect(document.activeElement).toBe(inDialog(shareWords["unshare.keep"]));
  pressInDialog(shareWords["share.retry"]);
  expect(document.activeElement).toBe(search());
  await find(fill(shareWords["unshare.ask"], { person: bob }));
  expect(document.activeElement).toBe(search());

  const release = app.hold("unshare");
  pressInDialog(shareWords["unshare.submit"]);
  await waitFor(() => expect(app.sent("unshare")).toHaveLength(1));
  pressInDialog(shareWords["share.close"]);
  openShare();
  await within(dialog()).findByRole("button", { name: shareWords["unshare.busy"] });
  expect(document.activeElement).toBe(search());
  release(problem(504, "deadline-exceeded"));
  await find(unfinished(bob));
});

// OP-444: a live region added together with its text is often not read out, so each one is in the page first.
test("results and successes appear in live regions that were there before them", async () => {
  viewer(CAROL);
  await openDialog(app.queryClient);
  const regions = within(dialog()).getAllByRole("status");
  type("mallory");
  expect(regions.some((region) => region.contains(text("Nobody found")))).toBe(true);
  await shareWith("bob", /Bob/);
  expect(regions).toContain(await find(done(bob)));
  await remove("Carol Jones");
  expect(regions).toContain(await find(gone("Carol Jones")));
});

test("N16, L14: a 412 asks again by name; Cancel sends nothing and leaves the dialog open with the choice kept", async () => {
  await openDialog(app.queryClient);
  app.state.version = 5;
  await shareWith("bob", /Bob/);
  expect(await find(fill(conflictWords["conflict.body.share"], { id: bob }))).toBeTruthy();
  pressInDialog(conflictWords["conflict.cancel"]);
  expect(text(conflictWords["conflict.heading"])).toBeNull();
  expect(search().value).toBe(bob);
  expect(app.sent("share")).toHaveLength(1);
  pressInDialog(shareWords["share.submit"]);
  await find(done(bob));
  expect(headers(app.sent("share"), "if-match")).toEqual(['"1"', '"5"']);
});
