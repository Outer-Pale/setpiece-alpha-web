// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { catalogue } from "../src/messages/catalogue";
import { ContactLine } from "../src/messages/contact";

// The contact line (design/message-catalogue.md, "How to read it", Contact line).
beforeEach(() => {
  document.head.innerHTML = '<meta name="support-contact" content="Sam {contact} &lt;Lee&gt;">';
});
afterEach(() => {
  cleanup();
  document.head.innerHTML = "";
});

const NONE = ["unauthenticated", "forbidden", "not-found", "not-found-or-no-access", "precondition-failed", "validation-failed", "too-many-requests"];

test.each(Object.keys(catalogue))("%s shows the contact when its row offers help", (key) => {
  render(<ContactLine message={catalogue[key]!} />);
  expect(screen.queryAllByText("Need help? Contact Sam {contact} <Lee>.")).toHaveLength(NONE.includes(key) ? 0 : 1);
});

test("with no contact set, no row shows a line", () => {
  document.head.innerHTML = "";
  const { container } = render(<ContactLine message={catalogue["app-error"]!} />);
  expect(container.innerHTML).toBe("");
});
