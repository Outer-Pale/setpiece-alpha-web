// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { DeletedState } from "../src/examples/conflict";
import { ExamplePage } from "../src/examples/example-page";
import { catalogue } from "../src/messages/catalogue";
import { conflictWords } from "../src/messages/conflict-words";
import { fill, words } from "../src/messages/words";

// Independent test for OP-457 (jit): the detail page's three headings (the
// example's name, "Example not available" and Deleted) each name the document
// with the page.title row from design/screens.md, and each is a focus target
// (tabindex -1), not a plain h1.
const read = vi.hoisted(() => ({ value: {} as unknown }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
  useNavigate: () => () => {},
}));
vi.mock("@/api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useExample: () => read.value,
}));

afterEach(() => {
  cleanup();
  document.title = "";
});

const title = (page: string) => fill(words["page.title"], { page });

function expectPageHeading(text: string) {
  const heading = screen.getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe(text);
  expect(heading.getAttribute("tabindex")).toBe("-1");
  expect(document.title).toBe(title(text));
}

test("jit pages: the Deleted state names the document and its heading can take focus", () => {
  render(<DeletedState id="0198-deleted" />);
  expectPageHeading(conflictWords["deleted.heading"]);
});

test("jit pages: Example not available (a 404 on the read) names the document", () => {
  read.value = { isPending: false, isError: true, error: { status: 404, code: "not-found" } };
  render(<ExamplePage id="0198-missing" />);
  expectPageHeading(catalogue["not-found-or-no-access"]!.title);
});

test("jit pages: the title follows the example's name exactly, placeholder-like characters and all", () => {
  const name = "Q4 {page} $& plan";
  read.value = { isPending: false, isError: false, data: { data: { id: "1", name, version: 3, access: { change: false, share: false } }, etag: '"3"' } };
  render(<ExamplePage id="1" />);
  expectPageHeading(name);
});
