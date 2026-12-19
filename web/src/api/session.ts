import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { CSRF_HEADER } from "./client";
import { ApiError, toApiError, unreachable } from "./problem";

// The helper's own routes (AF-03, AF-04; the 18 Dec review's interface
// contract, "Who am I" and "Sign out"). They are in no OpenAPI contract, so the
// type is written by hand. Nothing from here is stored in the browser except in
// the query cache's memory (A9).
export type Me = { personId: string; name: string | null; email: string | null; organisation: string | null };

async function helper(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await globalThis.fetch(path, { ...init, credentials: "same-origin", cache: "no-store", headers: CSRF_HEADER });
  } catch (cause) {
    if (init.signal?.aborted) throw cause;
    throw unreachable(cause);
  }
  if (!response.ok) throw toApiError(response, await response.json().catch(() => undefined));
  return response;
}

export const meQuery = () =>
  queryOptions<Me, ApiError>({
    queryKey: ["auth", "me"],
    queryFn: async ({ signal }) => (await (await helper("/auth/me", { signal })).json()) as Me,
    // Asked once per page load: a lapse shows on the next action (AF-02, A8),
    // not when the tab regains focus.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

export const useMe = () => useQuery(meQuery());

export const signOutKey = ["auth", "logout"] as const;

/**
 * POST /auth/logout. A 401 means the session had already gone, which is what
 * signing out wants, so it counts as done and does not send the person to sign in.
 */
export const useSignOut = (onSignedOut: () => void) =>
  useMutation<void, ApiError>({
    mutationKey: signOutKey,
    mutationFn: async () => {
      try {
        await helper("/auth/logout", { method: "POST" });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
    },
    retry: false,
    onSuccess: onSignedOut,
  });
