import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useCreateExample } from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { words } from "@/messages/words";
import { NameForm } from "./name-form";

// Create (design/screens.md): a dialog on the list with one Name field; saving
// creates the example and opens it (AF-11).
export function CreateDialog() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const create = useCreateExample((result) => {
    setOpen(false);
    void navigate({ to: "/examples/$id", params: { id: result.data.id } });
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) create.reset();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button className="self-start">{words["action.create"]}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{words["create.heading"]}</DialogTitle>
        </DialogHeader>
        <NameForm defaultName="" submitLabel={words["action.create"]} action={create} toInput={(name) => ({ name })} />
      </DialogContent>
    </Dialog>
  );
}
