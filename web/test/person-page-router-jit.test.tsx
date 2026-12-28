// @vitest-environment happy-dom
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createQueryClient } from "../src/api/retry";
import { peopleWords as w } from "../src/messages/people-words";
import { personWords as p } from "../src/messages/person-words";
import { fill } from "../src/messages/words";
import { router } from "../src/router";

// Independent test for plan 3.9 (jit): the real routes, from the list to one person, on to another while the first one's
// change is in flight, and back. The shell is a stand-in.
vi.mock("../src/shell/shell-layout", async () => {
  const { Outlet } = await import("@tanstack/react-router");
  return { ShellLayout: () => <Outlet /> };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const person = (n: number, name: string, admin = false) => ({
  id: `0a5c1f2e-1111-4a11-8a11-00000000000${n}`,
  name,
  email: `person${n}@example.test`,
  status: "active",
  admin,
});
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

test("jit next-person: a change in flight on one person's page says nothing on the next person's", async () => {
  const alice = person(1, "Alice Example", true);
  const bob = person(2, "Bob Example");
  const carol = person(3, "Carol Example");
  const people = [alice, bob, carol];
  const seen: string[] = [];
  let letGo = () => {};
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", async (input: Request | string) => {
    const path = new URL(typeof input === "string" ? input : input.url, location.origin).pathname;
    seen.push(path);
    if (path === "/auth/me") return json({ personId: alice.id, name: alice.name, email: alice.email, organisation: "Development" });
    if (path === "/api/v1/people/me") return json({ admin: true });
    if (path === "/api/v1/people/invites") return json({ items: [] });
    if (path === "/api/v1/people/members") return json({ items: people });
    if (path === `/api/v1/people/members/${bob.id}/deactivate`) {
      await new Promise<void>((resolve) => (letGo = resolve));
      bob.status = "deactivated";
      return json({ id: bob.id });
    }
    const one = people.find(({ id }) => path === `/api/v1/people/members/${id}`);
    if (one) return json(one);
    throw new Error(`no route for ${path}`);
  });
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: ["/organisation/people"] }) });
  await act(async () => void (await router.load()));
  render(
    <QueryClientProvider client={createQueryClient({ retryDelay: () => 0 })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByRole("link", { name: bob.name }));
  await screen.findByRole("heading", { level: 1, name: bob.name });
  expect(router.state.location.pathname).toBe(`/organisation/people/${bob.id}`);
  fireEvent.click(await screen.findByRole("button", { name: p["deactivate.open"] }));
  fireEvent.click(within(screen.getByRole("group")).getByRole("button", { name: p["deactivate.submit"] }));
  await waitFor(() => expect(seen).toContain(`/api/v1/people/members/${bob.id}/deactivate`));

  await act(async () => void (await router.navigate({ to: "/organisation/people/$id", params: { id: carol.id } })));
  await screen.findByRole("heading", { level: 1, name: carol.name });
  await screen.findByRole("button", { name: p["deactivate.open"] });
  expect(screen.queryByRole("group")).toBeNull();
  const before = seen.length;
  letGo();
  await waitFor(() => expect(seen.length).toBeGreaterThan(before));
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
  for (const name of [bob.name, carol.name]) expect(screen.queryByText(fill(p["deactivate.done"], { person: name }))).toBeNull();
  expect(screen.getByText(w["status.active"])).toBeTruthy();
  // Nothing of Bob's change holds hers back.
  fireEvent.click(screen.getByRole("button", { name: p["admin.make.open"] }));
  expect(screen.getByRole("group", { name: fill(p["admin.make.ask"], { person: carol.name }) })).toBeTruthy();

  fireEvent.click(screen.getByRole("link", { name: p["person.back"] }));
  const row = (await screen.findByRole("link", { name: bob.name })).closest("li")!;
  await waitFor(() => expect(row.textContent).toContain(w["status.deactivated"]));
});
