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
import { fill, words } from "@/messages/words";
import { ProblemState } from "./problem-state";

// Delete confirmation (design/screens.md, AF-13): confirm, saving, failed.
// Deleting ends on the list. The ETag is the one seen when the dialog opened.
export function DeleteDialog({ example, etag }: { example: Example; etag: Etag }) {
  const navigate = useNavigate();
  const [opened, setOpened] = useState<Etag | null>(null);
  const remove = useDeleteExample(() => {
    setOpened(null);
    void navigate({ to: "/examples" });
  });
  return (
    <Dialog
      open={opened !== null}
      onOpenChange={(next) => {
        if (next) remove.reset();
        setOpened(next ? etag : null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">{words["action.delete"]}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{words["delete.heading"]}</DialogTitle>
          <DialogDescription>{fill(words["delete.body"], { name: example.name })}</DialogDescription>
        </DialogHeader>
        {remove.error && <ProblemState error={remove.error} onRetry={remove.retry} />}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{words["action.cancel"]}</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={remove.isPending}
            aria-busy={remove.isPending || undefined}
            onClick={() => opened && remove.mutate({ id: example.id, etag: opened })}
          >
            {remove.isPending ? words["action.busy"] : words["action.delete"]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
