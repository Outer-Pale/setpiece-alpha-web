import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useDeleteExample, type Etag, type Example } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { conflictWords } from "@/messages/conflict-words";
import { fill, words } from "@/messages/words";
import { inConflict, useReportFailure, type ChangeTracker } from "./conflict";
import { ProblemState } from "./problem-state";

// Delete confirmation (design/screens.md, AF-13): confirm, saving, failed.
// Deleting ends on the list. The ETag is the one seen when the dialog opened.
// A 412 asks again with the current name and version (design/flow-conflict.md
// C3): Delete anyway sends the current ETag with a new key, Keep it closes the
// dialog on the example as it is now. A 404 goes to the page's Deleted state (C6, C7).
export function DeleteDialog({ example, etag, tracker }: { example: Example; etag: Etag; tracker?: ChangeTracker }) {
  const navigate = useNavigate();
  // The ETag the dialog was opened with, then the one each attempt was sent with.
  const [opened, setOpened] = useState<Etag | null>(null);
  const remove = useDeleteExample(() => {
    // No tracker.closed(): the page is leaving, and a render now would read
    // the deleted example again.
    setOpened(null);
    void navigate({ to: "/examples" });
  });
  useReportFailure(remove.error, tracker);
  const conflict = inConflict(remove.error);
  const send = (sendWith: Etag) => {
    if (!remove.isPending) {
      setOpened(sendWith);
      tracker?.sent();
    }
    remove.mutate({ id: example.id, etag: sendWith });
  };
  const failed = remove.error && remove.error.kind !== "conflict" && remove.error.status !== 404 ? remove.error : null;
  return (
    <Dialog
      open={opened !== null}
      onOpenChange={(next) => {
        if (next) remove.reset();
        else tracker?.closed();
        setOpened(next ? etag : null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">{words["action.delete"]}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{conflict ? conflictWords["conflict.heading"] : words["delete.heading"]}</DialogTitle>
          <DialogDescription>
            {conflict
              ? fill(conflictWords["conflict.body.delete"], { name: example.name, version: example.version })
              : fill(words["delete.body"], { name: example.name })}
          </DialogDescription>
        </DialogHeader>
        {failed && <ProblemState error={failed} onRetry={remove.retry} />}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{conflict ? conflictWords["conflict.keep"] : words["action.cancel"]}</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={remove.isPending}
            aria-busy={remove.isPending || undefined}
            onClick={() => opened && send(conflict ? etag : opened)}
          >
            {remove.isPending ? words["action.busy"] : conflict ? conflictWords["conflict.deleteAnyway"] : words["action.delete"]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
