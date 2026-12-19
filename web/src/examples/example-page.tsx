import { Link } from "@tanstack/react-router";
import { useExample } from "@/api";
import { Skeleton } from "@/components/ui/skeleton";
import { catalogue } from "@/messages/catalogue";
import { fill, words } from "@/messages/words";
import { ProblemState } from "./problem-state";

// A 400, 403 or 404 on the read is one state, after one request: the retry
// policy never repeats these (A6, AF-24; review X-13).
const NOT_AVAILABLE = new Set([400, 403, 404]);

// Example detail (design/screens.md), read-only. The person's access waits for
// the `access` field (T1-02, B5), which the vendored contract does not have yet.
export function ExamplePage({ id }: { id: string }) {
  const example = useExample(id);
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
  return (
    <>
      <h1 className="text-lg font-medium">{name}</h1>
      <p>{fill(words["example.version"], { version })}</p>
    </>
  );
}
