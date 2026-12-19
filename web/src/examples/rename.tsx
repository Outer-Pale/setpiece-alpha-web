import { useState } from "react";
import { useRenameExample, type Etag, type Example } from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { words } from "@/messages/words";
import { NameForm } from "./name-form";

// Rename dialog (design/screens.md, AF-13). The ETag is the one the person saw
// when they opened the dialog, kept for the whole dialog, so a background
// refetch cannot turn a stale rename into an overwrite (AF-20). A 412 shows
// its catalogue row until the conflict flow (T3-07, OP-440) lands.
export function RenameDialog({ example, etag }: { example: Example; etag: Etag }) {
  const [opened, setOpened] = useState<Etag | null>(null);
  const rename = useRenameExample(() => setOpened(null));
  return (
    <Dialog
      open={opened !== null}
      onOpenChange={(next) => {
        if (next) rename.reset();
        setOpened(next ? etag : null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">{words["action.rename"]}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{words["rename.heading"]}</DialogTitle>
        </DialogHeader>
        {opened && (
          <NameForm
            defaultName={example.name}
            submitLabel={words["action.save"]}
            action={rename}
            toInput={(name) => ({ id: example.id, etag: opened, name })}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
