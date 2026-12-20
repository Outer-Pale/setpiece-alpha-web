import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import type { ApiError } from "@/api";
import { Input } from "@/components/ui/input";
import { conflictWords } from "@/messages/conflict-words";
import { clearDraft } from "@/session/drafts";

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
