import { useUnshareExample, type Etag, type Example } from "@/api";
import { shareWords } from "@/messages/share-words";
import { PersonDialog } from "./share-dialog";

// Remove access (design/flow-share.md, U1 to U7; AF-15). The revoke goes to
// permissions before sample changes anything, so a failed revoke fails the
// request; Retry sends the identical revoke with the same key and If-Match
// (U3). A 504 has no Retry, but Remove access again does the same (U4).
export function UnshareDialog({ example, etag, onDone }: { example: Example; etag: Etag; onDone: (notice: string) => void }) {
  return (
    <PersonDialog
      example={example}
      etag={etag}
      useAction={useUnshareExample}
      done={shareWords["unshare.done"]}
      onDone={onDone}
      trigger={shareWords["unshare.submit"]}
      heading={shareWords["unshare.heading"]}
      description={shareWords["unshare.body"]}
      submitLabel={shareWords["unshare.submit"]}
      retryLabel={shareWords["unshare.retry"]}
      failedText={{ "authz-unavailable": shareWords["unshare.failed"] }}
    />
  );
}
