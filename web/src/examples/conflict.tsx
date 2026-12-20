import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import type { ApiError } from "@/api";
import { Input } from "@/components/ui/input";
import { conflictWords } from "@/messages/conflict-words";
import { clearDraft } from "@/session/drafts";
import { PageHeading } from "@/shell/page-heading";

// The edit-conflict flow (design/flow-conflict.md, OP-440), shared by the
// rename, delete, share and remove-access dialogs.

/**
 * A change is in conflict when it answered 412. The mutation's onError reads
 * the example again and is awaited before the error is set, so by then the
 * page already shows the current name, version and ETag. A malformed If-Match
 * is a 412 too, with an unchanged ETag, and is the same branch (flow, "Not branches").
 */
export function inConflict(error: ApiError | null): boolean {
  return error?.kind === "conflict";
}

/**
 * What a change dialog tells the page, so a gone example ends in Deleted (C6,
 * C7). `sent` comes before the call, so the page already knows a change is
 * under way when the read after a 412 answers 404: that read can reach the page
 * before the dialog sees the 412, and the page then unmounts the dialog.
 * `closed` ends it, so a later 404 on the page is "Example not available" again.
 */
export type ChangeTracker = {
  sent: (yourText?: string) => void;
  closed: () => void;
  failed: (error: ApiError) => void;
};

/** Tells the tracker, if given, of each new error of a change. */
export function useReportFailure(error: ApiError | null, tracker: ChangeTracker | undefined) {
  useEffect(() => {
    if (error) tracker?.failed(error);
  }, [error, tracker]);
}

/** The conflict panel's heading and body (C1 to C5). Flow words win over the catalogue row. */
export function ConflictNotice({ body }: { body: string }) {
  return (
    <div role="alert" className="flex flex-col gap-1">
      <h3 className="font-medium">{conflictWords["conflict.heading"]}</h3>
      <p>{body}</p>
    </div>
  );
}

/**
 * The Deleted state (C6, C7): the example went while the person was changing
 * it. After a rename their text is shown read-only so they can copy it.
 */
export function DeletedState({ id, yourText }: { id: string; yourText?: string | undefined }) {
  useEffect(() => {
    clearDraft(`rename:${id}`);
  }, [id]);
  return (
    <>
      <PageHeading>{conflictWords["deleted.heading"]}</PageHeading>
      <p>{conflictWords["deleted.body"]}</p>
      {yourText !== undefined && (
        <div className="flex flex-col gap-1">
          <label htmlFor="deleted-your-text" className="text-sm font-medium">
            {conflictWords["deleted.yourText"]}
          </label>
          <Input id="deleted-your-text" readOnly value={yourText} />
        </div>
      )}
      <Link to="/examples">{conflictWords["deleted.back"]}</Link>
    </>
  );
}
