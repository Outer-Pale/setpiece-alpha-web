import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./problem";

// The one retry policy for queries and mutations (AF-22, AF-24): retry when the
// network failed, on 409 (a twin of this action is still running: same key,
// so it replays), or when the Problem says `retryable`; never on the statuses
// below; at most MAX_RETRIES times.
export const MAX_RETRIES = 3;
const NEVER = new Set([401, 403, 404, 412, 422, 428]);

/** An answer that asking again cannot change: a 400 that says not retryable, or a status in NEVER. */
export function isFinal(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status === undefined) return false;
  return NEVER.has(error.status) || (error.status === 400 && !error.retryable);
}

export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES || !(error instanceof ApiError)) return false;
  if (error.kind === "unreachable") return true;
  if (error.status === undefined || NEVER.has(error.status)) return false;
  return error.status === 409 || error.retryable;
}

export const retryDelay = (failureCount: number): number => Math.min(500 * 2 ** failureCount, 4000);

export function createQueryClient(options: { retryDelay?: (failureCount: number) => number } = {}): QueryClient {
  const delay = options.retryDelay ?? retryDelay;
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, retryDelay: delay },
      mutations: { retry: shouldRetry, retryDelay: delay },
    },
  });
}
