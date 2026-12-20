import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useExample } from "@/api";
import { Skeleton } from "@/components/ui/skeleton";
import { catalogue } from "@/messages/catalogue";
import { fill, words } from "@/messages/words";
import { accessWord } from "./access";
import { DeletedState, type ChangeTracker } from "./conflict";
import { DeleteDialog } from "./delete";
import { ProblemState } from "./problem-state";
import { RenameDialog } from "./rename";
import { ShareDialog } from "./share-dialog";
import { UnshareDialog } from "./unshare";
import { PageHeading } from "@/shell/page-heading";

// A 400, 403 or 404 on the read is one state, after one request: the retry
// policy never repeats these (A6, AF-24; review X-13).
const NOT_AVAILABLE = new Set([400, 403, 404]);

// Example detail (design/screens.md): name, version, the person's access, and
// only the actions that access allows (AF-13, A4): a viewer sees none, not
// greyed ones. A share or unshare that worked leaves its notice here.
export function ExamplePage({ id }: { id: string }) {
  const example = useExample(id);
  // design/flow-conflict.md: while a change sent from this page is open, a 404
  // on it (C7) or on the read after its 412 (C6) is Deleted, not "Example not
  // available". `yourText` is a rename's typed name, to copy.
  const [change, setChange] = useState<{ yourText?: string | undefined } | null>(null);
  const [gone, setGone] = useState(false);
  const tracker = useMemo<ChangeTracker>(
    () => ({
      sent: (yourText) => setChange({ yourText }),
      closed: () => setChange(null),
      failed: (error) => {
        if (error.status === 404) setGone(true);
      },
    }),
    [],
  );
  const deleted = change && (gone || example.error?.status === 404) ? change : null;
  const [notice, setNotice] = useState<string>();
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
          <PageHeading>{state.title}</PageHeading>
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
      <PageHeading>{name}</PageHeading>
      <p>{fill(words["example.version"], { version })}</p>
      <p>{accessWord(access)}</p>
      {(access.change || access.share) && (
        <div className="flex gap-2">
          {access.change && <RenameDialog example={data} etag={etag} tracker={tracker} />}
          {access.change && <DeleteDialog example={data} etag={etag} tracker={tracker} />}
          {access.share && <ShareDialog example={data} etag={etag} onDone={setNotice} tracker={tracker} />}
          {access.share && <UnshareDialog example={data} etag={etag} onDone={setNotice} tracker={tracker} />}
        </div>
      )}
      {/* Always rendered, so the notice is announced when it appears (OP-444). */}
      <p role="status">{notice}</p>
    </>
  );
}
