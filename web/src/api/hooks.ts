import { queryOptions, useMutation, useQuery, type QueryClient, type UseMutationOptions, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, call } from "./client";
import { readEtag, type Etag, type WithEtag } from "./etag";
import type { paths as PeoplePaths } from "./generated/people";
import type { paths } from "./generated/sample";
import { startAction, type Action } from "./idempotency";
import { ApiError } from "./problem";
import { isFinal } from "./retry";

// Query and mutation hooks for sample's routes and the people service's (AN-11: screens use only
// these). The option factories are exported to src/api's tests; screens use the hooks.

export type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;
type Body<T> = T extends { requestBody: { content: { "application/json": infer B } } } ? B : never;

export type ExampleSummary = Json<paths["/v1/examples"]["get"]["responses"][200]>[number];
export type Example = Json<paths["/v1/examples/{id}"]["get"]["responses"][200]>;
/** What a change answers: the example without the reader's `access` (B5 is on reads only). */
export type ChangedExample = Json<paths["/v1/examples/{id}"]["patch"]["responses"][200]>;
/** One entry of who has access. Someone can be in the list twice: an owner who shared with themselves. */
export type Holder = Json<paths["/v1/examples/{id}/holders"]["get"]["responses"][200]>["items"][number];
/** An active colleague; the name or the email can be missing. */
export type Person = Json<PeoplePaths["/v1/people"]["get"]["responses"][200]>["items"][number];
/** An invite nobody has used; `expired` when its link ran out first. */
export type Invite = Json<PeoplePaths["/v1/people/invites"]["get"]["responses"][200]>["items"][number];
/** Someone in the organisation as its admins see them, deactivated people included. */
export type Member = Json<PeoplePaths["/v1/people/members"]["get"]["responses"][200]>["items"][number];
export type MemberChange = "reset-password" | "make-admin" | "remove-admin" | "deactivate" | "reactivate";
export type MemberChangeInput = { id: string; change: MemberChange };
export type SendInviteInput = Body<PeoplePaths["/v1/people/invites"]["post"]>;
export type InviteInput = { id: string };
export type CreateExampleInput = Body<paths["/v1/examples"]["post"]>;
// A change carries the ETag of the read the person acted on (useExample's
// `data.etag`), not whatever the cache holds when it is sent: a background
// refetch must not turn a stale change into a silent overwrite (AF-20).
type Versioned = { id: string; etag: Etag };
export type RenameExampleInput = Versioned & Body<paths["/v1/examples/{id}"]["patch"]>;
export type DeleteExampleInput = Versioned;
export type ShareExampleInput = Versioned & Body<paths["/v1/examples/{id}/viewers"]["post"]>;
export type UnshareExampleInput = Versioned & { user: string };

export const exampleKeys = {
  all: ["examples"] as const,
  list: () => ["examples", "list"] as const,
  detail: (id: string) => ["examples", "detail", id] as const,
  // Not under "examples": every change waits for those reads, and must not wait for this one.
  holders: (id: string) => ["example-holders", id] as const,
};

export const examplesQuery = () =>
  queryOptions<ExampleSummary[], ApiError>({
    queryKey: exampleKeys.list(),
    queryFn: async ({ signal }) => (await call(() => api.GET("/v1/examples", { signal }), { signal })).data,
  });

/** The detail keeps the ETag of its read with the record (AF-20). */
export const exampleQuery = (id: string) =>
  queryOptions<WithEtag<Example>, ApiError>({
    queryKey: exampleKeys.detail(id),
    queryFn: async ({ signal }): Promise<WithEtag<Example>> => {
      const { data, response } = await call(() => api.GET("/v1/examples/{id}", { params: { path: { id } }, signal }), { signal });
      return { data, etag: readEtag(response) };
    },
    // A refused or missing example is one request (A6, AF-24): not again on
    // focus or reconnect, nor on coming back to the page; Try again is the person's.
    refetchOnWindowFocus: (query) => !isFinal(query.state.error),
    refetchOnReconnect: (query) => !isFinal(query.state.error),
    retryOnMount: false,
  });

/** Everything a paged list answered; `more` when it is longer than MAX_PAGES pages, so somebody is missing. */
export type Whole<Item> = { items: Item[]; more: boolean };
const PAGE_SIZE = 500;
export const MAX_PAGES = 10;

export async function readAll<Item>(
  read: (query: { pageSize: number; pageToken?: string }) => Promise<{ data: { items: Item[]; nextPageToken?: string } }>,
  maxPages = MAX_PAGES,
): Promise<Whole<Item>> {
  const items: Item[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const { data } = await read({ pageSize: PAGE_SIZE, ...(pageToken !== undefined && { pageToken }) });
    items.push(...data.items);
    pageToken = data.nextPageToken;
    if (pageToken === undefined) return { items, more: false };
  }
  return { items, more: true };
}

/** Who has access to an example, by id only. A page that fails fails the whole read, so a short list never reads as complete. */
export const holdersQuery = (id: string) =>
  queryOptions<Whole<Holder>, ApiError>({
    queryKey: exampleKeys.holders(id),
    // Dropped when the dialog closes: opening it again must not show the last opening's list as today's.
    gcTime: 0,
    queryFn: ({ signal }) =>
      readAll((query) => call(() => api.GET("/v1/examples/{id}/holders", { params: { path: { id }, query }, signal }), { signal })),
  });

/**
 * The active people of the person's organisation. The service has no search, so that a typed name is never in a
 * server's log; the Share dialog searches this list (plan 2.3).
 */
export const colleaguesQuery = () =>
  queryOptions<Whole<Person>, ApiError>({
    queryKey: ["people"],
    queryFn: ({ signal }) => readAll((query) => call(() => api.GET("/v1/people", { params: { query }, signal }), { signal })),
  });

/**
 * Not again when the person comes back to the tab, once an admin route has refused them: the page would show itself for a
 * moment, then the refusal again (plan 3.6). Opening the page again asks afresh.
 */
export const NOT_ONCE_FINAL = {
  refetchOnWindowFocus: (query: { state: { error: ApiError | null } }) => !isFinal(query.state.error),
  refetchOnReconnect: (query: { state: { error: ApiError | null } }) => !isFinal(query.state.error),
};

/** The organisation's unused invites, for its admins; anyone else is refused with `forbidden`. */
export const invitesQuery = () =>
  queryOptions<Whole<Invite>, ApiError>({
    queryKey: ["invites"],
    queryFn: ({ signal }) => readAll((query) => call(() => api.GET("/v1/people/invites", { params: { query }, signal }), { signal })),
    ...NOT_ONCE_FINAL,
  });

const memberKeys = {
  all: ["members"] as const,
  list: () => ["members", "list"] as const,
  detail: (id: string) => ["members", "detail", id] as const,
};

/** Everyone in the organisation, deactivated people too, and who is an admin. For its admins, as the invites are. */
export const membersQuery = () =>
  queryOptions<Whole<Member>, ApiError>({
    queryKey: memberKeys.list(),
    queryFn: ({ signal }) => readAll((query) => call(() => api.GET("/v1/people/members", { params: { query }, signal }), { signal })),
    ...NOT_ONCE_FINAL,
  });

export const memberQuery = (id: string) =>
  queryOptions<Member, ApiError>({
    queryKey: memberKeys.detail(id),
    queryFn: async ({ signal }) => (await call(() => api.GET("/v1/people/members/{id}", { params: { path: { id } }, signal }), { signal })).data,
    ...NOT_ONCE_FINAL,
  });

/** Whether the person is an admin, for the menu only. A platform without the route answers 404. */
export const adminQuery = () =>
  queryOptions<{ admin: boolean }, ApiError>({
    queryKey: ["admin"],
    queryFn: async ({ signal }) => (await call(() => api.GET("/v1/people/me", { signal }), { signal })).data,
  });

type ChangeOptions<Input, Result> = UseMutationOptions<Result, ApiError<Input>, Action<Input>>;

/** After a 412 the cached detail is stale: refetch it for the conflict view. */
function onConflict(queryClient: QueryClient, error: ApiError<unknown>, id: string) {
  if (error.kind === "conflict") return queryClient.invalidateQueries({ queryKey: exampleKeys.detail(id) });
}

function afterChange(queryClient: QueryClient, id: string, result: WithEtag<ChangedExample> | null) {
  // A change answers without `access`; the person's own access is the same
  // after their change, so the cached read's flags carry over until the refetch.
  if (result)
    queryClient.setQueryData(exampleQuery(id).queryKey, (old) =>
      old ? { data: { ...result.data, access: old.data.access }, etag: result.etag } : undefined,
    );
  else queryClient.removeQueries({ queryKey: exampleKeys.detail(id) });
  // Every change moves the version, which the list shows too.
  return queryClient.invalidateQueries({ queryKey: exampleKeys.all });
}

/** Read who has access again after a share or a removal, whether it worked or not. Nothing waits for it. */
function reloadHolders(queryClient: QueryClient, id: string) {
  void queryClient.invalidateQueries({ queryKey: exampleKeys.holders(id) });
}

export const createExampleMutation = (queryClient: QueryClient): ChangeOptions<CreateExampleInput, WithEtag<ChangedExample>> => ({
  mutationFn: async ({ input, key }) => {
    const { data, response } = await call(
      () => api.POST("/v1/examples", { body: input, headers: { "idempotency-key": key } }),
      { intended: input },
    );
    return { data, etag: readEtag(response) };
  },
  onSuccess: (result) => afterChange(queryClient, result.data.id, result),
});

export const renameExampleMutation = (queryClient: QueryClient): ChangeOptions<RenameExampleInput, WithEtag<ChangedExample>> => ({
  mutationFn: async ({ input, key }) => {
    const { id, etag, ...body } = input;
    const { data, response } = await call(
      () =>
        api.PATCH("/v1/examples/{id}", {
          params: { path: { id } },
          body,
          headers: { "if-match": etag, "idempotency-key": key },
        }),
      { intended: input },
    );
    return { data, etag: readEtag(response) };
  },
  onSuccess: (result, { input }) => afterChange(queryClient, input.id, result),
  onError: (error, { input }) => onConflict(queryClient, error, input.id),
});

export const deleteExampleMutation = (queryClient: QueryClient): ChangeOptions<DeleteExampleInput, void> => ({
  mutationFn: async ({ input, key }) => {
    const { etag } = input;
    await call(
      () =>
        api.DELETE("/v1/examples/{id}", {
          params: { path: { id: input.id } },
          headers: { "if-match": etag, "idempotency-key": key },
        }),
      { intended: input },
    );
  },
  onSuccess: (_result, { input }) => afterChange(queryClient, input.id, null),
  onError: (error, { input }) => onConflict(queryClient, error, input.id),
});

export const shareExampleMutation = (queryClient: QueryClient): ChangeOptions<ShareExampleInput, WithEtag<ChangedExample>> => ({
  mutationFn: async ({ input, key }) => {
    const { id, etag, ...body } = input;
    const { data, response } = await call(
      () =>
        api.POST("/v1/examples/{id}/viewers", {
          params: { path: { id } },
          body,
          headers: { "if-match": etag, "idempotency-key": key },
        }),
      { intended: input },
    );
    return { data, etag: readEtag(response) };
  },
  onSuccess: (result, { input }) => {
    reloadHolders(queryClient, input.id);
    return afterChange(queryClient, input.id, result);
  },
  // The example first: if a 412's read finds it gone, the page has left the dialog and the list isn't read.
  onError: async (error, { input }) => {
    await onConflict(queryClient, error, input.id);
    reloadHolders(queryClient, input.id);
  },
});

export const unshareExampleMutation = (queryClient: QueryClient): ChangeOptions<UnshareExampleInput, WithEtag<ChangedExample>> => ({
  mutationFn: async ({ input, key }) => {
    const { etag } = input;
    const { data, response } = await call(
      () =>
        api.DELETE("/v1/examples/{id}/viewers/{user}", {
          params: { path: { id: input.id, user: input.user } },
          headers: { "if-match": etag, "idempotency-key": key },
        }),
      { intended: input },
    );
    return { data, etag: readEtag(response) };
  },
  onSuccess: (result, { input }) => {
    reloadHolders(queryClient, input.id);
    return afterChange(queryClient, input.id, result);
  },
  // The example first: if a 412's read finds it gone, the page has left the dialog and the list isn't read.
  onError: async (error, { input }) => {
    await onConflict(queryClient, error, input.id);
    reloadHolders(queryClient, input.id);
  },
});

/**
 * Reads the people and the invites again. Someone may have joined since, so it is all of them. A change that worked waits for
 * it, so that no row still offers the invite it replaced; one that failed doesn't, so that the person hears of it at once.
 */
const reloadPeople = (queryClient: QueryClient) =>
  Promise.all(
    [invitesQuery().queryKey, colleaguesQuery().queryKey, memberKeys.all].map(async (queryKey) => {
      // A first load still running would be kept instead of read again, and it may have missed the change.
      await queryClient.cancelQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey });
    }),
  );

// The answers have no name or email address, so nothing is taken from them.
function peopleMutation<Input>(queryClient: QueryClient, send: (action: Action<Input>) => ReturnType<typeof call>): ChangeOptions<Input, void> {
  return {
    mutationFn: async (action) => void (await send(action)),
    onSuccess: async () => void (await reloadPeople(queryClient)),
    onError: () => void reloadPeople(queryClient),
  };
}

export const sendInviteMutation = (queryClient: QueryClient) =>
  peopleMutation<SendInviteInput>(queryClient, ({ input, key }) =>
    call(() => api.POST("/v1/people/invites", { body: input, headers: { "idempotency-key": key } })),
  );

export const resendInviteMutation = (queryClient: QueryClient) =>
  peopleMutation<InviteInput>(queryClient, ({ input: { id }, key }) =>
    call(() => api.POST("/v1/people/invites/{id}/resend", { params: { path: { id } }, body: {}, headers: { "idempotency-key": key } })),
  );

export const cancelInviteMutation = (queryClient: QueryClient) =>
  peopleMutation<InviteInput>(queryClient, ({ input: { id }, key }) =>
    call(() => api.DELETE("/v1/people/invites/{id}", { params: { path: { id } }, headers: { "idempotency-key": key } })),
  );

export const changeMemberMutation = (queryClient: QueryClient) =>
  peopleMutation<MemberChangeInput>(queryClient, ({ input: { id, change }, key }) =>
    call(() => api.POST(`/v1/people/members/{id}/${change}`, { params: { path: { id } }, body: {}, headers: { "idempotency-key": key } })),
  );

/**
 * A change as a user action: `mutate(input)` starts an action with a new key and
 * is ignored while one is running (AF-25, A3); `retry()` repeats the last action
 * with the same key and ETag, for a failure that is not a conflict (after a
 * conflict the person decides again, which is a new action). After any other
 * failure, `mutate` with the same input is that retry too, so pressing Save again on
 * an unchanged form cannot make a second change (AF-21, A3). `onSuccess` runs
 * after the cache is updated, and `onFailure` once the retries are spent, while
 * the screen is still mounted. `input` is what the last action sent.
 */
function useAction<Input, Result>(
  options: ChangeOptions<Input, Result>,
  onSuccess?: (result: Result, input: Input) => void,
  onFailure?: (error: ApiError<Input>, input: Input) => void,
) {
  const running = useRef(false);
  // `running` is cleared on the mutation itself, not on this `mutate` call: a
  // reset() while it is pending (a dialog closed mid-save) drops the call's own
  // callbacks, which would leave every later action ignored.
  const mutation = useMutation({ ...options, onSettled: () => void (running.current = false) });
  const run = (action: Action<Input>) => {
    if (running.current) return;
    running.current = true;
    mutation.mutate(action, {
      onSuccess: (result) => onSuccess?.(result, action.input),
      onError: (error) => onFailure?.(error, action.input),
    });
  };
  // A conflict or a bug is not retried: the person (or the app) decides again.
  const retriable = mutation.error && mutation.error.kind !== "conflict" && mutation.error.kind !== "bug";
  const failed = retriable ? mutation.variables : undefined;
  return {
    data: mutation.data,
    input: mutation.variables?.input,
    error: mutation.error,
    status: mutation.status,
    isPending: mutation.isPending,
    reset: mutation.reset,
    mutate: (input: Input) => run(failed && JSON.stringify(failed.input) === JSON.stringify(input) ? failed : startAction(input)),
    retry: () => {
      if (mutation.variables) run(mutation.variables);
    },
  };
}

export const useExamples = () => useQuery(examplesQuery());
/**
 * With `enabled`, reads the list once to learn whether the API lets the person in at all. True until the first
 * attempt has an answer, and never again: the Examples page reads the same query, so its reads must not count.
 */
export function useAccountCheck(enabled: boolean): boolean {
  const check = useQuery({ ...examplesQuery(), enabled, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false });
  return enabled && check.isLoading && !check.isFetched && check.failureCount === 0;
}
export const useExample = (id: string) => useQuery(exampleQuery(id));
export const useCreateExample = (onSuccess?: (result: WithEtag<ChangedExample>) => void) =>
  useAction(createExampleMutation(useQueryClient()), onSuccess);
export const useRenameExample = (onSuccess?: (result: WithEtag<ChangedExample>) => void) =>
  useAction(renameExampleMutation(useQueryClient()), onSuccess);
export const useDeleteExample = (onSuccess?: () => void) => useAction(deleteExampleMutation(useQueryClient()), onSuccess);
/** Who has access, read again every time the dialog that shows it opens. */
export const useHolders = (id: string) => useQuery(holdersQuery(id));
export const useColleagues = () => useQuery(colleaguesQuery());
export const useShareExample = (
  onSuccess?: (result: WithEtag<ChangedExample>, input: ShareExampleInput) => void,
  onFailure?: (error: ApiError<ShareExampleInput>, input: ShareExampleInput) => void,
) => useAction(shareExampleMutation(useQueryClient()), onSuccess, onFailure);
export const useUnshareExample = (
  onSuccess?: (result: WithEtag<ChangedExample>, input: UnshareExampleInput) => void,
  onFailure?: (error: ApiError<UnshareExampleInput>, input: UnshareExampleInput) => void,
) => useAction(unshareExampleMutation(useQueryClient()), onSuccess, onFailure);
export const useInvites = () => useQuery(invitesQuery());
/** `onSent` runs even when the page has gone by then; the other two don't. */
export function useSendInvite(onSent: () => void, onSuccess: () => void, onFailure: (error: ApiError<SendInviteInput>) => void) {
  const options = sendInviteMutation(useQueryClient());
  return useAction<SendInviteInput, void>(
    {
      ...options,
      onSuccess: (...sent) => {
        onSent();
        return options.onSuccess?.(...sent);
      },
    },
    onSuccess,
    onFailure,
  );
}
export const useResendInvite = () => useAction(resendInviteMutation(useQueryClient()));
export const useCancelInvite = () => useAction(cancelInviteMutation(useQueryClient()));
export const useMembers = () => useQuery(membersQuery());
export const useMember = (id: string) => useQuery(memberQuery(id));
/**
 * `leave` may answer a promise for a change that ends the admin's own session: it is waited for in place of the reload,
 * which could only be refused, even when the page has gone by then. When it fails, the reload says how things are.
 */
export function useChangeMember(leave: (input: MemberChangeInput) => Promise<void> | undefined) {
  const options = changeMemberMutation(useQueryClient());
  return useAction<MemberChangeInput, void>({
    ...options,
    onSuccess: async (...sent) => {
      const left = await leave(sent[1].input)?.then(
        () => true,
        () => false,
      );
      if (!left) await options.onSuccess?.(...sent);
    },
  });
}
/** True only once the platform has said so. */
export const useIsAdmin = (): boolean => useQuery(adminQuery()).data?.admin === true;
/** With `refused`, an admin route has just said the person isn't an admin, so the menu drops its item now. */
export function useNotAdmin(refused: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (refused) queryClient.setQueryData(adminQuery().queryKey, { admin: false });
  }, [refused, queryClient]);
}
