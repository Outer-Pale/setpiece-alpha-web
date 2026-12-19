import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import type { ApiError, Etag } from "@/api";
import { Input } from "@/components/ui/input";
import { conflictWords } from "@/messages/conflict-words";
import { clearDraft } from "@/session/drafts";

// The edit-conflict flow (design/flow-conflict.md, OP-440), shared by the
// rename, delete, share and remove-access dialogs.

/**
 * A change is in conflict once it answered 412 and the read after it has come
 * back: the current ETag is no longer the one the change was sent with. Until
 * then the dialog waits, so the panel never shows the old name as the current one.
 */
export function inConflict(error: ApiError | null, sentWith: Etag | null, current: Etag): boolean {
  return error?.kind === "conflict" && sentWith !== null && current !== sentWith;
}

/** What a dialog tells the page when its change failed, so a gone example ends in Deleted (C6, C7). */
export type OnChangeFailed = (error: ApiError, yourText?: string) => void;

/** Calls `onFailed`, if given, once for each new error of a change. */
export function useReportFailure(error: ApiError | null, onFailed: OnChangeFailed | undefined, yourText?: () => string | undefined) {
  useEffect(() => {
    if (error) onFailed?.(error, yourText?.());
    // yourText is read when the error arrives; a new function each render is not a new error.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, onFailed]);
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
      <h1 className="text-lg font-medium">{conflictWords["deleted.heading"]}</h1>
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
