import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useExample } from "@/api";
import { Skeleton } from "@/components/ui/skeleton";
import { catalogue } from "@/messages/catalogue";
import { fill, words } from "@/messages/words";
import { accessWord } from "./access";
import { DeleteDialog } from "./delete";
import { ProblemState } from "./problem-state";
import { RenameDialog } from "./rename";
import { ShareDialog } from "./share-dialog";
import { UnshareDialog } from "./unshare";

// A 400, 403 or 404 on the read is one state, after one request: the retry
// policy never repeats these (A6, AF-24; review X-13).
const NOT_AVAILABLE = new Set([400, 403, 404]);

// Example detail (design/screens.md): name, version, the person's access, and
// only the actions that access allows (AF-13, A4): a viewer sees none, not
// greyed ones. A share or unshare that worked leaves its notice here.
export function ExamplePage({ id }: { id: string }) {
  const example = useExample(id);
  const [notice, setNotice] = useState<string>();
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
  const { data, etag } = example.data;
  const { name, version, access } = data;
  return (
    <>
      <h1 className="text-lg font-medium">{name}</h1>
      <p>{fill(words["example.version"], { version })}</p>
      <p>{accessWord(access)}</p>
      {(access.change || access.share) && (
        <div className="flex gap-2">
          {access.change && <RenameDialog example={data} etag={etag} />}
          {access.change && <DeleteDialog example={data} etag={etag} />}
          {access.share && <ShareDialog example={data} etag={etag} onDone={setNotice} />}
          {access.share && <UnshareDialog example={data} etag={etag} onDone={setNotice} />}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
    </>
  );
}
