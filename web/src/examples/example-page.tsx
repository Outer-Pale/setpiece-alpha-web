import { Link } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { useExample, type ApiError } from "@/api";
import { Skeleton } from "@/components/ui/skeleton";
import { catalogue } from "@/messages/catalogue";
import { fill, words } from "@/messages/words";
import { DeletedState } from "./conflict";
import { DeleteDialog } from "./delete";
import { ProblemState } from "./problem-state";
import { RenameDialog } from "./rename";

// A 400, 403 or 404 on the read is one state, after one request: the retry
// policy never repeats these (A6, AF-24; review X-13).
const NOT_AVAILABLE = new Set([400, 403, 404]);

// Example detail (design/screens.md), read-only. The person's access waits for
// the `access` field (T1-02, B5), which the vendored contract does not have yet.
export function ExamplePage({ id }: { id: string }) {
  const example = useExample(id);
  // design/flow-conflict.md: a change that answered 404 ends in Deleted (C7);
  // after a 412 the detail is read again, and a 404 there is Deleted too (C6),
  // not "Example not available". `yourText` is a rename's typed name.
  const [gone, setGone] = useState<{ yourText?: string | undefined } | null>(null);
  const [changed, setChanged] = useState<{ yourText?: string | undefined } | null>(null);
  const onFailed = useCallback((error: ApiError, yourText?: string) => {
    if (error.status === 404) setGone({ yourText });
    else if (error.kind === "conflict") setChanged({ yourText });
  }, []);
  const deleted = gone ?? (changed && example.error?.status === 404 ? changed : null);
  if (deleted) return <DeletedState id={id} yourText={deleted.yourText} />;
  if (example.isPending) {
    return (
      <div role="status" aria-label={words["example.loading"]} className="flex flex-col gap-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-5 w-24" />
      </div>
    );
  }
  if (example.isError) {
    const error = example.error;
    if (error.status !== undefined && NOT_AVAILABLE.has(error.status)) {
      const state = catalogue["not-found-or-no-access"]!;
      return (
        <>
          <h1 className="text-lg font-medium">{state.title}</h1>
          <p>{state.body}</p>
          <Link to="/examples">{words["action.to-list"]}</Link>
        </>
      );
    }
    return <ProblemState error={error} onRetry={() => void example.refetch()} />;
  }
  const { name, version } = example.data.data;
  // Rename and Delete are for `access.change` (AF-13); until the vendored
  // contract has the field they show to everyone, and a viewer's try is a 403.
  return (
    <>
      <h1 className="text-lg font-medium">{name}</h1>
      <p>{fill(words["example.version"], { version })}</p>
      <div className="flex gap-2">
        <RenameDialog example={example.data.data} etag={example.data.etag} onFailed={onFailed} />
        <DeleteDialog example={example.data.data} etag={example.data.etag} onFailed={onFailed} />
      </div>
    </>
  );
}
