import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { api, call } from "./client";
import { etagOfListed } from "./etag";
import type { paths } from "./generated/sample";
import { exampleKeys, NOT_ONCE_FINAL, readAll, type Json } from "./hooks";
import { newIdempotencyKey } from "./idempotency";
import { ApiError } from "./problem";
import { shouldRetry } from "./retry";

// What someone owns, and transferring it (plan 3.12; the answers are in set-piece-project's docs/designs/org-admin.md,
// "Transferring an item"). Each item is a request of its own, with its own Idempotency-Key and its own answer.

/** Something a person owns, as an admin sees it: never what is in it. */
export type OwnedItem = Json<paths["/v1/owners/{person}/examples"]["get"]["responses"][200]>["items"][number];

const ownedQuery = (person: string) =>
  queryOptions<OwnedItem[], ApiError>({
    queryKey: ["owned", person],
    queryFn: async ({ signal }) => {
      // Every page, however many: a list cut short would leave a leaver's items behind unseen.
      const { items } = await readAll(
        (query) => call(() => api.GET("/v1/owners/{person}/examples", { params: { path: { person }, query }, signal }), { signal }),
        Infinity,
      );
      // An item whose transfer stopped can come twice; the later copy has the newer version.
      return [...new Map(items.map((item) => [item.id, item])).values()].sort((a, b) => a.name.localeCompare(b.name));
    },
    ...NOT_ONCE_FINAL,
  });

export type TransferItem = OwnedItem & {
  key: string;
  /** `left`: still to transfer. `gone`: deleted, or someone else's now. `unknown`: nothing said whether it moved. */
  outcome: "moved" | "left" | "gone" | "unknown";
  /** What the last try answered, when that wasn't a move. */
  error?: ApiError | undefined;
};
/** Every try to give these items to one new owner. */
export type TransferRound = {
  from: string;
  to: string;
  items: TransferItem[];
  /** What moved to other new owners since the dialog opened, by their ids: it counts again when one is chosen again. */
  others: Record<string, TransferItem[]>;
};

/** T11, T12: the answer is about the new owner, so it is the same for every item. */
export const refusesNewOwner = (error: ApiError | undefined) => error?.code === "new-owner-not-active" || error?.code === "new-owner-is-you";

function outcomeOf(error: ApiError): TransferItem["outcome"] {
  if (error.status === 404 || error.code === "not-the-owner") return "gone";
  // The helper answers `unavailable` for a connection it lost too, when the item may have moved. sample's own
  // `authz-unavailable` says that this try didn't move it.
  if (error.status === undefined || (error.status >= 500 && error.code !== "authz-unavailable")) return "unknown";
  return error.code === "idempotency-in-progress" ? "unknown" : "left";
}

/** Whether an answer also settles an earlier try that had none: these come only once the service has seen who owns the item. */
const settles = (error: ApiError) => outcomeOf(error) === "gone" || refusesNewOwner(error) || error.code === "not-linked";

/** Sends what is due, one item after another: the items with no answer when there are any, else those left. */
async function send(queryClient: QueryClient, round: TransferRound): Promise<TransferRound> {
  const { from, to, items } = round;
  const due = items.some((item) => item.outcome === "unknown") ? "unknown" : "left";
  // Something tried before may have changed since the list was read. An item with no answer goes exactly as it was, until a 412
  // says that its version is an old one.
  const outdated = ({ outcome, error }: TransferItem) => outcome === due && error !== undefined && (due === "left" || error.status === 412);
  const listed =
    items.some(outdated)
      ? await queryClient.fetchQuery(ownedQuery(from)).catch(() => undefined)
      : undefined;
  const now = new Map(listed?.map((item) => [item.id, item]));

  const { retryDelay } = queryClient.getDefaultOptions().mutations ?? {};
  // One count of automatic retries for the whole round, and no more sending after two items in a row with no answer, so that a
  // platform that is down or hangs isn't waited for item by item.
  let retries = 0;
  let silent = 0;
  let refused: ApiError | undefined;
  const transfer = async (item: TransferItem): Promise<TransferItem> => {
    let unknown = item.outcome === "unknown";
    for (;;) {
      try {
        await call(() =>
          api.POST("/v1/examples/{id}/transfer", {
            params: { path: { id: item.id } },
            body: { from, to },
            headers: { "if-match": etagOfListed(item), "idempotency-key": item.key },
          }),
        );
        return { ...item, outcome: "moved", error: undefined };
      } catch (error) {
        // A session or an admin role that has ended is about the person, not the item: the page takes over.
        if (!(error instanceof ApiError) || error.status === 401 || error.status === 403) throw error;
        const outcome = outcomeOf(error);
        unknown ||= outcome === "unknown";
        if (!shouldRetry(retries, error)) return { ...item, outcome: unknown && !settles(error) ? "unknown" : outcome, error };
        const wait = typeof retryDelay === "function" ? retryDelay(retries, error) : (retryDelay ?? 0);
        retries += 1;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  };

  const sent: TransferItem[] = [];
  for (const item of items) {
    if (item.outcome !== due || silent === 2) sent.push(item);
    // One with no answer is still sent: it may have moved before the new owner was refused.
    else if (refused && due === "left") sent.push({ ...item, error: refused });
    else {
      const version = (outdated(item) && now.get(item.id)?.version) || item.version;
      const result = await transfer(version === item.version ? item : { ...item, version, key: newIdempotencyKey() });
      if (refusesNewOwner(result.error)) refused = result.error;
      silent = result.outcome === "unknown" ? silent + 1 : 0;
      sent.push(result);
    }
  }
  return { ...round, items: sent };
}

export const useOwned = (person: string) => useQuery(ownedQuery(person));

/**
 * Transfers items to one new owner. `start` begins with that owner, and `again` sends what `round` still has to settle: the
 * same requests for the items with no answer, else the items left, each with its present version. Both are ignored while one
 * is running, and what someone owns is read again after each. `error` is only for what stopped the whole transfer.
 */
export function useTransfer(onSettled: (round: TransferRound) => void) {
  const queryClient = useQueryClient();
  const running = useRef(false);
  const { mutate, variables, data, error, isPending, status, reset } = useMutation<TransferRound, ApiError, TransferRound>({
    mutationFn: (round) => send(queryClient, round),
    onSettled: async (round, _error, { from }) => {
      running.current = false;
      const queryKey = ownedQuery(from).queryKey;
      await queryClient.cancelQueries({ queryKey });
      const reload = queryClient.invalidateQueries({ queryKey: ["owned"] });
      // The admin's own items are among their examples too.
      void queryClient.invalidateQueries({ queryKey: exampleKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["example-holders"] });
      // As after a change to a person: one that worked waits for the list, one that didn't is heard of at once.
      if (round?.items.every((item) => item.outcome === "moved")) await reload;
    },
  });
  const run = (round: TransferRound) => {
    if (running.current || isPending) return;
    running.current = true;
    mutate(round, { onSuccess: onSettled });
  };
  return {
    round: data,
    /** What is on its way, while it is. */
    sent: isPending ? variables : undefined,
    error,
    status,
    isPending,
    reset,
    /** After a round for someone else, `items` are what that one left. */
    start: (from: string, to: string, items: (OwnedItem | TransferItem)[]) => {
      const others = data ? { ...data.others, [data.to]: data.items.filter((item) => item.outcome === "moved") } : {};
      const moved = others[to] ?? [];
      run({ from, to, others, items: [...moved, ...items.map((item) => ({ ...item, key: newIdempotencyKey(), outcome: "left" as const }))] });
    },
    again: () => {
      const last = data ?? variables;
      if (last) run(last);
    },
  };
}
