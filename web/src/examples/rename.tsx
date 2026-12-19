import { useRef, useState } from "react";
import { useRenameExample, type Etag, type Example, type RenameExampleInput } from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { conflictWords } from "@/messages/conflict-words";
import { fill, words } from "@/messages/words";
import { clearDraft, readDraft, writeDraft } from "@/session/drafts";
import { ConflictNotice, inConflict, useReportFailure, type OnChangeFailed } from "./conflict";
import { NameForm } from "./name-form";

type RenameDraft = { name: string; etag: Etag };

// Rename dialog (design/screens.md, AF-13). The ETag is the one the person saw
// when they opened the dialog, kept for the whole dialog, so a background
// refetch cannot turn a stale rename into an overwrite (AF-20). The typed
// name is kept as a draft with that ETag, so after a sign-in round trip the
// dialog opens again as the person left it (AF-02, A8; OP-433).
//
// A 412 is the conflict panel (design/flow-conflict.md C1, C2): once the
// example has been read again it shows the current name and version, and the
// field, now "Your change", keeps what the person typed. Apply my change sends
// it again with the current ETag and a new key; Discard my change sends
// nothing and puts the current name in the field. A 404 goes to the page's
// Deleted state with the typed name (C6, C7).
export function RenameDialog({ example, etag, onFailed }: { example: Example; etag: Etag; onFailed?: OnChangeFailed }) {
  const draftKey = `rename:${example.id}`;
  const [restored, setRestored] = useState(() => readDraft<RenameDraft>(draftKey));
  // The ETag the dialog was opened with, then the one each attempt was sent with.
  const [opened, setOpened] = useState<Etag | null>(restored?.etag ?? null);
  // Remounts the form when Discard puts the current name in the field.
  const [round, setRound] = useState(0);
  const sentName = useRef<string | undefined>(undefined);
  const close = () => {
    clearDraft(draftKey);
    setRestored(undefined);
    setOpened(null);
  };
  const rename = useRenameExample(close);
  useReportFailure(rename.error, onFailed, () => sentName.current);
  const conflict = inConflict(rename.error, opened, etag);
  const action = {
    ...rename,
    mutate: (input: RenameExampleInput) => {
      if (!rename.isPending) {
        sentName.current = input.name;
        setOpened(input.etag);
      }
      rename.mutate(input);
    },
  };
  const discard = () => {
    rename.reset();
    setOpened(etag);
    setRestored(undefined);
    writeDraft(draftKey, { name: example.name, etag } satisfies RenameDraft);
    setRound((n) => n + 1);
  };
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
        {conflict && (
          <ConflictNotice body={fill(conflictWords["conflict.body.rename"], { name: example.name, version: example.version })} />
        )}
        {opened && (
          <NameForm
            key={round}
            defaultName={restored?.name ?? example.name}
            label={conflict ? conflictWords["conflict.yourChange"] : undefined}
            submitLabel={conflict ? conflictWords["conflict.apply"] : words["action.save"]}
            cancel={conflict ? { label: conflictWords["conflict.discard"], onClick: discard } : undefined}
            action={action}
            toInput={(name) => ({ id: example.id, etag: conflict ? etag : opened, name })}
            onNameChange={(name) => writeDraft(draftKey, { name, etag: opened } satisfies RenameDraft)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
