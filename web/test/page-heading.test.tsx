// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { fill, words } from "../src/messages/words";
import { PageHeading } from "../src/shell/page-heading";

// OP-457 (OP-444 finding F3; WCAG 2.4.2, 2.4.3): each page's heading names the
// document, and after a route change focus goes to the new page's heading, so
// a keyboard or screen-reader user starts there rather than at <body>.
afterEach(cleanup);

const title = (page: string) => fill(words["page.title"], { page });
const heading = () => screen.getByRole("heading", { level: 1 });

test("the first page sets the title and leaves focus alone; a new route's heading takes focus", () => {
  history.replaceState(null, "", "/examples");
  render(<PageHeading>{words["examples.heading"]}</PageHeading>);
  expect(document.title).toBe(title("Examples"));
  expect(document.activeElement).toBe(document.body);
  cleanup();

  // Create opens the new example: a new path, and its heading arrives once the read answers.
  history.pushState(null, "", "/examples/1");
  render(<PageHeading>Plan</PageHeading>);
  expect(document.title).toBe(title("Plan"));
  expect(document.activeElement).toBe(heading());
  cleanup();

  // Delete goes back to the list.
  history.pushState(null, "", "/examples");
  render(<PageHeading>{words["examples.heading"]}</PageHeading>);
  expect(document.activeElement).toBe(heading());
});

test("on the same route a changed heading (a rename) updates the title without moving focus", () => {
  history.pushState(null, "", "/examples/2");
  const { rerender } = render(<PageHeading>Old</PageHeading>);
  heading().blur();
  rerender(<PageHeading>New</PageHeading>);
  expect(document.title).toBe(title("New"));
  expect(document.activeElement).toBe(document.body);
});
