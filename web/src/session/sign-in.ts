import { useSyncExternalStore } from "react";
import { ApiError } from "@/api";

// The 401 rule (AF-01, AF-02, AF-24): any 401 from /auth/me or /api sends the
// browser to sign in once, and the helper brings it back to the same path. A
// 403 is never a session problem, but `no-organization` stops the whole app
// (plan 1.8). Registered on the query client in main.tsx.

/** sessionStorage key: when the last sign-in redirect started (A9: a time, nothing else). */
export const SIGN_IN_MARKER = "alpha.signin";
/** A 401 this soon after a redirect means sign-in came back without a session. */
export const STALL_MS = 30_000;

/** Full-page navigation; tests replace `assign`. */
export const navigation = { assign: (url: string) => window.location.assign(url) };

let redirecting = false;
let stalled = false;
let noOrganization: ApiError | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener));
function setStalled(next: boolean) {
  stalled = next;
  for (const listener of listeners) listener();
}
function setNoOrganization(next: ApiError | null) {
  noOrganization = next;
  for (const listener of listeners) listener();
}

/**
 * Sends the browser to /auth/login with the current path, once per page load.
 * If the last redirect was under STALL_MS ago, sign-in came back and still
 * got a 401 (the cookie did not stick, or /api refuses the token while
 * /auth/me accepts the session), so it stops and shows `sign-in-stalled`
 * instead of looping between Keycloak and the app. The marker is not cleared
 * on success: it only ages out, so a 401 from /api counts as much as one
 * from /auth/me.
 */
export function signInAgain() {
  if (redirecting || stalled) return;
  const last = Number(sessionStorage.getItem(SIGN_IN_MARKER));
  if (last && Date.now() - last < STALL_MS) return setStalled(true);
  redirecting = true;
  sessionStorage.setItem(SIGN_IN_MARKER, String(Date.now()));
  navigation.assign(`/auth/login?return_to=${encodeURIComponent(location.pathname + location.search)}`);
}

/** The person's "Sign in again" from the stalled state. */
export function retrySignIn() {
  sessionStorage.removeItem(SIGN_IN_MARKER);
  setStalled(false);
  signInAgain();
}

export function onApiError(error: unknown) {
  if (!(error instanceof ApiError)) return;
  if (error.status === 401) signInAgain();
  if (error.code.replaceAll("_", "-") === "no-organization") setNoOrganization(error);
}

export const useSignInStalled = () => useSyncExternalStore(subscribe, () => stalled);

/** The answer that said the person is in no organisation; it stays until the page loads again. */
export const useNoOrganization = () => useSyncExternalStore(subscribe, () => noOrganization);

export function resetForTests() {
  redirecting = false;
  setNoOrganization(null);
  setStalled(false);
}
