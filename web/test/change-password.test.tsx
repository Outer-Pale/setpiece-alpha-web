// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { passwordWords as words } from "../src/messages/password-words";
import { ChangePassword } from "../src/profile/change-password";
import { navigation } from "../src/session/sign-in";

// Plan 3.10: Change password, states M1 to M7 of design/people-admin.md.
let assign: ReturnType<typeof vi.fn<(url: string) => void>>;
beforeEach(() => {
  assign = vi.fn<(url: string) => void>();
  navigation.assign = assign;
});
afterEach(cleanup);

const arrive = (search: string) => {
  history.replaceState({ key: "kept" }, "", `/me${search}`);
  render(<ChangePassword />, { wrapper: StrictMode });
};
const messages = () => [...screen.queryAllByRole("status"), ...screen.queryAllByRole("alert")];

test("M1, M2: opens Keycloak's page through the helper, coming back to /me, and can't be pressed twice", () => {
  arrive("");
  expect(screen.getByRole("heading", { name: words["password.heading"] })).toBeTruthy();
  expect(screen.getByText(words["password.body"])).toBeTruthy();
  expect(messages()).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: words["password.submit"] }));
  const url = new URL(assign.mock.calls[0]![0], location.origin);
  expect(url.pathname).toBe("/auth/login");
  expect(Object.fromEntries(url.searchParams)).toEqual({ return_to: "/me", kc_action: "UPDATE_PASSWORD" });
  const busy = screen.getByRole("button", { name: words["password.busy"] }) as HTMLButtonElement;
  expect(busy.disabled).toBe(true);
  fireEvent.click(busy);
  expect(assign).toHaveBeenCalledTimes(1);
});

test("M5: changed says so, takes focus, and leaves the address clean so a reload doesn't say it again", () => {
  arrive("?tab=a&kc_action_status=success");
  expect(screen.getByRole("status").textContent).toBe(words["password.done"]);
  expect(document.activeElement).toBe(screen.getByRole("status"));
  expect(location.pathname + location.search).toBe("/me?tab=a");
  expect(history.state).toEqual({ key: "kept" });
});

test("M6: cancelled shows no message", () => {
  arrive("?kc_action_status=cancelled");
  expect(messages()).toEqual([]);
  expect(location.search).toBe("");
});

test("M7: any other status says the old password still works; trying again clears it", () => {
  arrive("?kc_action_status=error");
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toBe(words["password.failed.title"] + words["password.failed.body"]);
  expect(document.activeElement).toBe(alert);
  fireEvent.click(screen.getByRole("button", { name: words["password.submit"] }));
  expect(messages()).toEqual([]);
});

test("Back from Keycloak's page, restored as it was left, frees the button", () => {
  arrive("");
  fireEvent.click(screen.getByRole("button", { name: words["password.submit"] }));
  act(() => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  expect(screen.getByRole("button", { name: words["password.submit"] })).toBeTruthy();
});
