import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useCreateExample } from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { words } from "@/messages/words";
import { clearDraft, readDraft, writeDraft } from "@/session/drafts";
import { NameForm } from "./name-form";

const DRAFT = "create:new";

// Create (design/screens.md): a dialog on the list with one Name field; saving
// creates the example and opens it (AF-11). The typed name is kept as a draft,
// so after a sign-in round trip the dialog opens again with it (AF-02; OP-433).
export function CreateDialog() {
  const navigate = useNavigate();
  const [restored, setRestored] = useState(() => readDraft<{ name: string }>(DRAFT));
  const [open, setOpen] = useState(restored !== undefined);
  const close = () => {
    clearDraft(DRAFT);
    setRestored(undefined);
    setOpen(false);
  };
  const create = useCreateExample((result) => {
    close();
    void navigate({ to: "/examples/$id", params: { id: result.data.id } });
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) return close();
        create.reset();
        setOpen(true);
      }}
    >
      <DialogTrigger asChild>
        <Button className="self-start">{words["action.create"]}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{words["create.heading"]}</DialogTitle>
        </DialogHeader>
        <NameForm
          defaultName={restored?.name ?? ""}
          submitLabel={words["action.create"]}
          action={create}
          toInput={(name) => ({ name })}
          onNameChange={(name) => writeDraft(DRAFT, { name })}
        />
      </DialogContent>
    </Dialog>
  );
}
