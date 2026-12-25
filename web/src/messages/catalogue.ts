// The message catalogue (design/message-catalogue.md), copied word for word;
// test/messages.test.ts keeps the two equal.
import type { ApiError } from "@/api";

export type Action = "retry" | "sign-in" | "sign-out" | "go-back" | "report" | "none";
export type Message = { title: string; body: string; action: Action };

export const catalogue: Record<string, Message> = {
  "unauthenticated": { title: "Your session has ended", body: "Sign in again to carry on. Anything you typed is kept.", action: "sign-in" },
  "sign-in-stalled": { title: "Sign-in did not complete", body: "Your browser may be blocking this site's cookies. Sign in once more, and report it if it happens again.", action: "sign-in" },
  "sign-in-failed": { title: "Sign-in didn't work", body: "Start again from the sign-in page.", action: "sign-in" },
  "logout-failed": { title: "Sign-out may not have finished", body: "You are signed out of this app, but maybe not everywhere. Sign in and sign out again to finish.", action: "sign-in" },
  "no-organization": { title: "Your account isn't set up", body: "You are signed in, but your account isn't in an organisation yet. Ask the person who gave you your account to add you, then sign out and sign in again.", action: "sign-out" },
  "forbidden": { title: "You can't do this", body: "You don't have permission to do this. If you think you should, ask the example's owner.", action: "go-back" },
  "not-found": { title: "Not found", body: "The page or item you asked for isn't here. Go back to your examples.", action: "go-back" },
  "not-found-or-no-access": { title: "Example not available", body: "It may have been deleted, or it hasn't been shared with you.", action: "go-back" },
  "precondition-failed": { title: "This example changed", body: "It changed after you opened it. What you typed is kept, so you can choose what to do.", action: "none" },
  "validation-failed": { title: "Check what you entered", body: "Some of what you entered can't be saved. Change it, then save again.", action: "none" },
  "payload-too-large": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "idempotency-in-progress": { title: "Still saving", body: "Your earlier attempt is still being saved. Wait a moment, then try again.", action: "retry" },
  "too-many-requests": { title: "Too many requests", body: "Setpiece is getting too many requests from you. Wait a minute before you carry on.", action: "none" },
  "status:429": { title: "Too many requests", body: "Setpiece is getting too many requests. Wait a moment, then try again.", action: "retry" },
  "internal-error": { title: "Something went wrong on our side", body: "This is a fault in Setpiece, not something you did. Copy the details below into a bug report.", action: "report" },
  "status:500": { title: "Something went wrong on our side", body: "This is a fault in Setpiece, not something you did. Copy the details below into a bug report.", action: "report" },
  "status:5xx": { title: "Something went wrong on our side", body: "This is a fault in Setpiece, not something you did. Copy the details below into a bug report.", action: "report" },
  "unavailable": { title: "Temporarily unavailable", body: "Part of Setpiece isn't answering right now. Try again in a few seconds.", action: "retry" },
  "authz-unavailable": { title: "Temporarily unavailable", body: "Setpiece can't check who has access right now. Try again in a few seconds.", action: "retry" },
  "status:503": { title: "Temporarily unavailable", body: "Part of Setpiece isn't answering right now. Try again in a few seconds.", action: "retry" },
  "status:502": { title: "Temporarily unavailable", body: "Part of Setpiece isn't answering right now. Try again in a few seconds.", action: "retry" },
  "gateway-timeout": { title: "This took too long", body: "Setpiece didn't answer in time. Try again.", action: "retry" },
  "status:504": { title: "This took too long", body: "Setpiece didn't answer in time. Try again.", action: "retry" },
  "deadline-exceeded": { title: "This took too long", body: "Setpiece didn't finish in time. If you were saving something, it may have been saved, so check before you do it again.", action: "go-back" },
  "relationship-invalid": { title: "That access change didn't work", body: "Setpiece refused this change of access. Copy the details below into a bug report.", action: "report" },
  "revoke-refused": { title: "That access change didn't work", body: "Setpiece refused this change of access. Copy the details below into a bug report.", action: "report" },
  "bad-request": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "idempotency-key-required": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "idempotency-key-reused": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "unprocessable": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "conflict": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "unsupported-media-type": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "precondition-required": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "request-header-fields-too-large": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "status:4xx": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
  "no-connection": { title: "Can't reach Setpiece", body: "Check your connection, then try again. Anything you typed is kept.", action: "retry" },
  "app-error": { title: "That didn't work", body: "This is a fault in the app, not something you did. Copy the details below into a bug report.", action: "report" },
};

/**
 * The row for a failed call ("Picking a row"): by the Problem's code, an
 * underscore read as a hyphen; else by `status:<nnn>`; else by the status class.
 * With no answer, `no-connection`.
 */
export function messageFor(error: ApiError): Message {
  if (error.kind === "unreachable") return catalogue["no-connection"]!;
  const byCode = error.problem ? catalogue[error.code.replaceAll("_", "-")] : undefined;
  const status = error.status ?? 500;
  return byCode ?? catalogue[`status:${status}`] ?? catalogue[status >= 400 && status < 500 ? "status:4xx" : "status:5xx"]!;
}

const RETRYABLE_WITHOUT_PROBLEM = new Set([429, 502, 503, 504]);

/** Whether the screen offers Retry (catalogue, "How to read it", Retry): the Problem's `retryable`, or a non-Problem 429/502/503/504, or no answer. */
export function canRetry(error: ApiError): boolean {
  if (error.kind === "unreachable") return true;
  if (error.problem) return error.retryable;
  return error.status !== undefined && RETRYABLE_WITHOUT_PROBLEM.has(error.status);
}
