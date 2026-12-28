import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { ApiError } from "../src/api/problem";
import { catalogue, canRetry, messageFor } from "../src/messages/catalogue";
import { conflictWords } from "../src/messages/conflict-words";
import { passwordWords } from "../src/messages/password-words";
import { peopleWords } from "../src/messages/people-words";
import { personWords } from "../src/messages/person-words";
import { shareWords } from "../src/messages/share-words";
import { transferWords } from "../src/messages/transfer-words";
import { words } from "../src/messages/words";

// The app's copies of the design tables must equal them word for word
// (CLAUDE.md: copy the design documents, don't reword them).
function table(file: string, heading: string): string[][] {
  const text = readFileSync(new URL(`../../design/${file}`, import.meta.url), "utf8");
  const section = text.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
  return section
    .split("\n")
    .filter((line) => line.startsWith("| ") && !line.startsWith("| key |"))
    .map((line) => line.slice(2, -2).split(" | "));
}

test("catalogue.ts equals design/message-catalogue.md", () => {
  const rows = table("message-catalogue.md", "Catalogue");
  expect(rows.length).toBeGreaterThan(30);
  expect(catalogue).toEqual(Object.fromEntries(rows.map(([key, , , title, body, action]) => [key, { title, body, action }])));
});

test("words.ts equals the words table in design/screens.md", () => {
  const rows = table("screens.md", "Words for Home, the list and the detail");
  expect(Object.keys(words).length).toBe(rows.length);
  expect(words).toEqual(Object.fromEntries(rows));
});

test("conflict-words.ts equals the Words table in design/flow-conflict.md", () => {
  const rows = table("flow-conflict.md", "Words")
    .filter(([key]) => key !== "Key")
    .map(([key, text]) => [key!.replaceAll("`", ""), text]);
  expect(rows.length).toBeGreaterThan(10);
  expect(conflictWords).toEqual(Object.fromEntries(rows));
});

test("share-words.ts equals the Words table in design/share-by-name.md", () => {
  const rows = table("share-by-name.md", "Words").filter(([key]) => key !== "Key");
  expect(rows.length).toBeGreaterThan(10);
  expect(shareWords).toEqual(Object.fromEntries(rows.map(([key, text]) => [key!.replaceAll("`", ""), text])));
});

test("password-words.ts equals the words table for My profile in design/people-admin.md", () => {
  const rows = table("people-admin.md", "Words for My profile").filter(([key]) => key !== "Key");
  expect(rows.length).toBeGreaterThan(5);
  expect(passwordWords).toEqual(Object.fromEntries(rows.map(([key, text]) => [key!.replaceAll("`", ""), text])));
});

test("people-words.ts equals the words table for People and Invite in design/people-admin.md", () => {
  const rows = table("people-admin.md", "Words for People and Invite").filter(([key]) => key !== "Key");
  expect(rows.length).toBeGreaterThan(5);
  expect(peopleWords).toEqual(Object.fromEntries(rows.map(([key, text]) => [key!.replaceAll("`", ""), text])));
});

test("person-words.ts equals the words table for the person page in design/people-admin.md", () => {
  const rows = table("people-admin.md", "Words for the person page").filter(([key]) => key !== "Key");
  expect(rows.length).toBeGreaterThan(5);
  expect(personWords).toEqual(Object.fromEntries(rows.map(([key, text]) => [key!.replaceAll("`", ""), text])));
});

test("transfer-words.ts equals the words table for What they own and Transfer in design/people-admin.md", () => {
  const rows = table("people-admin.md", "Words for What they own and Transfer").filter(([key]) => key !== "Key");
  expect(rows.length).toBeGreaterThan(5);
  expect(transferWords).toEqual(Object.fromEntries(rows.map(([key, text]) => [key!.replaceAll("`", ""), text])));
});

const problem = (status: number, code: string, retryable = false) =>
  new ApiError({ kind: "problem", status, code, retryable, problem: { type: "x", title: code, status, code, retryable } });

test.each([
  [problem(503, "authz-unavailable", true), "authz-unavailable"],
  [problem(500, "internal_error"), "internal-error"],
  [problem(418, "http-418"), "status:4xx"],
  [problem(599, "teapot"), "status:5xx"],
  [new ApiError({ kind: "unknown", status: 429, code: "unknown" }), "status:429"],
  [new ApiError({ kind: "unknown", status: 507, code: "unknown" }), "status:5xx"],
  [new ApiError({ kind: "unreachable", code: "unreachable" }), "no-connection"],
])("messageFor picks the row by code, then status, then class (%#)", (error, key) => {
  expect(messageFor(error)).toBe(catalogue[key]);
});

test.each([
  [problem(503, "unavailable", true), true],
  [problem(500, "internal-error", false), false],
  [problem(504, "deadline-exceeded", false), false],
  [new ApiError({ kind: "unknown", status: 502, code: "unknown" }), true],
  [new ApiError({ kind: "unknown", status: 500, code: "unknown" }), false],
  [new ApiError({ kind: "unreachable", code: "unreachable" }), true],
])("canRetry follows retryable, and counts 429/502/503/504 non-Problems and no answer as retryable (%#)", (error, expected) => {
  expect(canRetry(error)).toBe(expected);
});
