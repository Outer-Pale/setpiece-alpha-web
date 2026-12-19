import { queryOptions, useMutation, useQuery, type QueryClient, type UseMutationOptions, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { api, call } from "./client";
import { readEtag, type Etag, type WithEtag } from "./etag";
import type { paths } from "./generated/sample";
import { startAction, type Action } from "./idempotency";
import { ApiError } from "./problem";

// Query and mutation hooks for sample's seven routes (AN-11: screens use only
// these). The option factories are exported to src/api's tests; screens use the hooks.

type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;
type Body<T> = T extends { requestBody: { content: { "application/json": infer B } } } ? B : never;

export type ExampleSummary = Json<paths["/v1/examples"]["get"]["responses"][200]>[number];
export type Example = Json<paths["/v1/examples/{id}"]["get"]["responses"][200]>;
export type CreateExampleInput = Body<paths["/v1/examples"]["post"]>;
export type RenameExampleInput = { id: string } & Body<paths["/v1/examples/{id}"]["patch"]>;
export type DeleteExampleInput = { id: string };
export type ShareExampleInput = { id: string } & Body<paths["/v1/examples/{id}/viewers"]["post"]>;
export type UnshareExampleInput = { id: string; user: string };

export const exampleKeys = {
  all: ["examples"] as const,
  list: () => ["examples", "list"] as const,
  detail: (id: string) => ["examples", "detail", id] as const,
};

export const examplesQuery = () =>
  queryOptions({
    queryKey: exampleKeys.list(),
    queryFn: async ({ signal }) => (await call(() => api.GET("/v1/examples", { signal }), { signal })).data,
  });

/** The detail keeps the ETag of its read with the record (AF-20). */
export const exampleQuery = (id: string) =>
  queryOptions({
    queryKey: exampleKeys.detail(id),
    queryFn: async ({ signal }): Promise<WithEtag<Example>> => {
      const { data, response } = await call(() => api.GET("/v1/examples/{id}", { params: { path: { id } }, signal }), { signal });
      return { data, etag: readEtag(response) };
    },
  });

/**
 * The ETag of the cached detail. A change needs the detail read first (the list
 * carries no ETag). Read outside `call`, so a missing detail is not taken for a
 * network failure and retried.
 */
function cachedEtag(queryClient: QueryClient, id: string): Etag {
  const cached = queryClient.getQueryData(exampleQuery(id).queryKey);
  if (!cached) throw new Error(`API layer: read example ${id} with useExample before changing it`);
  return cached.etag;
}

type ChangeOptions<Input, Result> = UseMutationOptions<Result, ApiError<Input>, Action<Input>>;

function afterChange(queryClient: QueryClient, id: string, result: WithEtag<Example> | null) {
  if (result) queryClient.setQueryData(exampleQuery(id).queryKey, result);
  else queryClient.removeQueries({ queryKey: exampleKeys.detail(id) });
  // Every change moves the version, which the list shows too.
  return queryClient.invalidateQueries({ queryKey: exampleKeys.all });
}

export const createExampleMutation = (queryClient: QueryClient): ChangeOptions<CreateExampleInput, WithEtag<Example>> => ({
  mutationFn: async ({ input, key }) => {
    const { data, response } = await call(
      () => api.POST("/v1/examples", { body: input, headers: { "idempotency-key": key } }),
      { intended: input },
    );
    return { data, etag: readEtag(response) };
  },
  onSuccess: (result) => afterChange(queryClient, result.data.id, result),
});

export const renameExampleMutation = (queryClient: QueryClient): ChangeOptions<RenameExampleInput, WithEtag<Example>> => ({
  mutationFn: async ({ input, key }) => {
    const { id, ...body } = input;
    const etag = cachedEtag(queryClient, id);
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
});

export const deleteExampleMutation = (queryClient: QueryClient): ChangeOptions<DeleteExampleInput, void> => ({
  mutationFn: async ({ input, key }) => {
    const etag = cachedEtag(queryClient, input.id);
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
});

export const shareExampleMutation = (queryClient: QueryClient): ChangeOptions<ShareExampleInput, WithEtag<Example>> => ({
  mutationFn: async ({ input, key }) => {
    const { id, ...body } = input;
    const etag = cachedEtag(queryClient, id);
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
  onSuccess: (result, { input }) => afterChange(queryClient, input.id, result),
});

export const unshareExampleMutation = (queryClient: QueryClient): ChangeOptions<UnshareExampleInput, WithEtag<Example>> => ({
  mutationFn: async ({ input, key }) => {
    const etag = cachedEtag(queryClient, input.id);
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
  onSuccess: (result, { input }) => afterChange(queryClient, input.id, result),
});

/**
 * A change as a user action: `mutate(input)` starts an action with a new key and
 * is ignored while one is running (AF-25, A3); `retry()` repeats the last action
 * with the same key.
 */
function useAction<Input, Result>(options: ChangeOptions<Input, Result>) {
  const mutation = useMutation(options);
  const running = useRef(false);
  const run = (action: Action<Input>) => {
    if (running.current) return;
    running.current = true;
    mutation.mutate(action, { onSettled: () => (running.current = false) });
  };
  return {
    data: mutation.data,
    error: mutation.error,
    status: mutation.status,
    isPending: mutation.isPending,
    reset: mutation.reset,
    mutate: (input: Input) => run(startAction(input)),
    retry: () => {
      if (mutation.variables) run(mutation.variables);
    },
  };
}

export const useExamples = () => useQuery(examplesQuery());
export const useExample = (id: string) => useQuery(exampleQuery(id));
export const useCreateExample = () => useAction(createExampleMutation(useQueryClient()));
export const useRenameExample = () => useAction(renameExampleMutation(useQueryClient()));
export const useDeleteExample = () => useAction(deleteExampleMutation(useQueryClient()));
export const useShareExample = () => useAction(shareExampleMutation(useQueryClient()));
export const useUnshareExample = () => useAction(unshareExampleMutation(useQueryClient()));
