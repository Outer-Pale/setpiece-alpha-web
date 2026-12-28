import createClient from "openapi-fetch";
import type { paths as PeoplePaths } from "./generated/people";
import type { paths as SamplePaths } from "./generated/sample";
import { toApiError, unreachable } from "./problem";

// The only HTTP client (AN-05, AN-11). Calls go to the session helper on /api
// with the CSRF header on every call (R1, AN-02) and no tenant or identity
// header (AF-24): the helper adds the token, Kong the identity.
export const CSRF_HEADER = { "x-setpiece-csrf": "1" } as const;

export const api = createClient<SamplePaths & Omit<PeoplePaths, "/v1/people/{id}/active">>({
  baseUrl: `${location.origin}/api`,
  headers: CSRF_HEADER,
  // Looked up per call, so tests can stub fetch.
  fetch: (request) => globalThis.fetch(request),
});

type Answer<T> = { data?: T; error?: unknown; response: Response };

/** Runs one call; a failure throws an ApiError, a cancelled call throws as it was. */
export async function call<T, Intended = unknown>(
  run: () => Promise<Answer<T>>,
  options: { signal?: AbortSignal; intended?: Intended } = {},
): Promise<{ data: T; response: Response }> {
  let answer: Answer<T>;
  try {
    answer = await run();
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw unreachable(cause);
  }
  if (!answer.response.ok) throw toApiError(answer.response, answer.error, options.intended);
  return { data: answer.data as T, response: answer.response };
}
