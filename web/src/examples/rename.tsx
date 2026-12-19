import { useState } from "react";
import { useRenameExample, type Etag, type Example } from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { words } from "@/messages/words";
import { clearDraft, readDraft, writeDraft } from "@/session/drafts";
import { NameForm } from "./name-form";

type RenameDraft = { name: string; etag: Etag };

// Rename dialog (design/screens.md, AF-13). The ETag is the one the person saw
// when they opened the dialog, kept for the whole dialog, so a background
// refetch cannot turn a stale rename into an overwrite (AF-20). A 412 shows
// its catalogue row until the conflict flow (T3-07, OP-440) lands. The typed
// name is kept as a draft with that ETag, so after a sign-in round trip the
// dialog opens again as the person left it (AF-02, A8; OP-433).
export function RenameDialog({ example, etag }: { example: Example; etag: Etag }) {
  const draftKey = `rename:${example.id}`;
  const [restored, setRestored] = useState(() => readDraft<RenameDraft>(draftKey));
  const [opened, setOpened] = useState<Etag | null>(restored?.etag ?? null);
  const close = () => {
    clearDraft(draftKey);
    setRestored(undefined);
    setOpened(null);
  };
  const rename = useRenameExample(close);
  return (
    <Dialog
      open={opened !== null}
      onOpenChange={(next) => {
        if (!next) return close();
        rename.reset();
        setOpened(etag);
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
            defaultName={restored?.name ?? example.name}
            submitLabel={words["action.save"]}
            action={rename}
            toInput={(name) => ({ id: example.id, etag: opened, name })}
            onNameChange={(name) => writeDraft(draftKey, { name, etag: opened } satisfies RenameDraft)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
