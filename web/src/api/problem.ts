import type { components } from "./generated/sample";

// Every failed call becomes one ApiError (AF-22, AF-23). The body counts as a
// Problem only when it is application/problem+json: Kong's own 429 is plain JSON.
export type Problem = components["schemas"]["Problem"];

export type ApiErrorKind =
  | "problem" // a Problem from the platform or the helper
  | "conflict" // 412: the record changed since it was read; `intended` holds the change
  | "bug" // 422: the request was wrong, so the screen offers a bug report
  | "unreachable" // the request never got an answer
  | "unknown"; // an answer that is not a Problem

export class ApiError<Intended = unknown> extends Error {
  readonly kind: ApiErrorKind;
  /** HTTP status; undefined when unreachable. */
  readonly status: number | undefined;
  /** The Problem `code`, or "unreachable" or "unknown". */
  readonly code: string;
  readonly retryable: boolean;
  readonly errors: NonNullable<Problem["errors"]>;
  readonly problem: Problem | undefined;
  /** The caller's change, on a conflict. */
  readonly intended: Intended | undefined;

  constructor(fields: {
    kind: ApiErrorKind;
    status?: number | undefined;
    code: string;
    retryable?: boolean;
    problem?: Problem | undefined;
    intended?: Intended | undefined;
    cause?: unknown;
  }) {
    super(`${fields.kind} ${fields.status ?? ""} ${fields.code}`.replace(/\s+/g, " ").trim(), { cause: fields.cause });
    this.name = "ApiError";
    this.kind = fields.kind;
    this.status = fields.status;
    this.code = fields.code;
    this.retryable = fields.retryable ?? false;
    this.problem = fields.problem;
    this.errors = fields.problem?.errors ?? [];
    this.intended = fields.intended;
  }
}

function isProblem(body: unknown): body is Problem {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.code === "string" && typeof b.status === "number";
}

/** Maps a failed answer to an ApiError. `intended` is kept on a 412. */
export function toApiError<Intended>(response: Response, body: unknown, intended?: Intended): ApiError<Intended> {
  const status = response.status;
  const problemType = response.headers.get("content-type")?.toLowerCase().startsWith("application/problem+json");
  if (!problemType || !isProblem(body)) return new ApiError({ kind: "unknown", status, code: "unknown" });
  const kind: ApiErrorKind = status === 412 ? "conflict" : status === 422 ? "bug" : "problem";
  return new ApiError({
    kind,
    status,
    code: body.code,
    retryable: body.retryable === true,
    problem: body,
    intended: kind === "conflict" ? intended : undefined,
  });
}

export function unreachable(cause: unknown): ApiError<never> {
  return new ApiError({ kind: "unreachable", code: "unreachable", cause });
}
