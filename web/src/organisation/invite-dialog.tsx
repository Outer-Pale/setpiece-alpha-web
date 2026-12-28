import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useSendInvite, type ApiError, type SendInviteInput } from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ProblemState } from "@/examples/problem-state";
import { off } from "@/lib/busy";
import { peopleWords } from "@/messages/people-words";
import { fill } from "@/messages/words";
import { clearDraft, readDraft, writeDraft } from "@/session/drafts";
import { Notice } from "./notice";

// The Invite dialog (design/people-admin.md, "Invite"; the ids in the comments are its states). It stays open after an
// invite, for the next one.

const DRAFT = "invite:new";
const EMPTY: SendInviteInput = { firstName: "", lastName: "", email: "" };
const FIELDS = ["firstName", "lastName", "email"] as const;
type Field = (typeof FIELDS)[number];
type Errors = Partial<Record<Field, string>>;

const LABEL = { firstName: "invite.first", lastName: "invite.last", email: "invite.email" } as const;
const REQUIRED = { firstName: "invite.first.required", lastName: "invite.last.required", email: "invite.email.required" } as const;
const INVALID = { firstName: "invite.name.invalid", lastName: "invite.name.invalid", email: "invite.email.invalid" } as const;
/** The contract's email pattern, for what is already trimmed. */
const EMAIL = /^[^\s@]+@[^\s@]+$/;

/** The fields the service refused (I2). */
function refusedFields(error: ApiError): Errors {
  if (error.code !== "validation-failed") return {};
  const refused = FIELDS.filter((field) => error.errors.some((e) => e.pointer === `/${field}`));
  return Object.fromEntries(refused.map((field) => [field, peopleWords[INVALID[field]]]));
}

/**
 * The dialog's state, held by the page: an invite in flight goes on when the dialog closes, and no other change may start
 * meanwhile.
 */
export function useInvite() {
  // What was typed survives a sign-in round trip, and the dialog opens again with it (AF-02).
  const [typed, setTyped] = useState(() => readDraft<SendInviteInput>(DRAFT) ?? EMPTY);
  const [open, setOpen] = useState(typed !== EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const type = (next: SendInviteInput) => {
    setTyped(next);
    writeDraft(DRAFT, next);
  };
  const empty = () => {
    setTyped(EMPTY);
    clearDraft(DRAFT);
  };
  // The draft goes only once the invite has: a sign-in, or leaving the page, can come while it is in flight.
  const send = useSendInvite(
    () => clearDraft(DRAFT),
    empty,
    (error) => {
      setErrors(refusedFields(error));
      // Closed while it was in flight: a failure must not go unseen.
      setOpen(true);
    },
  );
  return { typed, type, empty, open, setOpen, errors, setErrors, send };
}

type Invite = ReturnType<typeof useInvite>;

export function InviteDialog({ invite, busy, onStart }: { invite: Invite; busy: boolean; onStart: () => void }) {
  const { empty, open, setOpen, setErrors, send } = invite;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setErrors({});
        // An invite in flight goes on, and shows as busy if the dialog is opened again.
        if (!send.isPending) {
          send.reset();
          empty();
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button className="self-start">{peopleWords["invite.open"]}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{peopleWords["invite.heading"]}</DialogTitle>
          <DialogDescription>{peopleWords["invite.body"]}</DialogDescription>
        </DialogHeader>
        <InviteForm invite={invite} busy={busy} onStart={onStart} />
      </DialogContent>
    </Dialog>
  );
}

function InviteForm({ invite: { typed, type, empty, errors, setErrors, send }, busy, onStart }: { invite: Invite; busy: boolean; onStart: () => void }) {
  const ids = useId();
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({});
  const message = useRef<HTMLDivElement>(null);
  const focusFirst = (wrong: Errors) => inputs.current[FIELDS.find((field) => wrong[field])!]?.focus();

  // An invite that ends moves the focus to what it says: a field that was refused, else the message.
  // One that failed after the dialog closed has just opened it again, so this starts with the failure.
  const wasSending = useRef(send.isPending || send.status === "error");
  useEffect(() => {
    if (wasSending.current && !send.isPending) {
      if (Object.keys(errors).length) focusFirst(errors);
      else message.current?.focus();
    }
    wasSending.current = send.isPending;
  }, [send.isPending, errors]);

  const input = Object.fromEntries(FIELDS.map((field) => [field, typed[field].trim()])) as SendInviteInput;
  // Once the fields say something else, Try again would send that; Send invite is there for it.
  const unchanged = FIELDS.every((field) => input[field] === send.input?.[field]);
  const submit = () => {
    if (busy) return;
    const wrong: Errors = {};
    for (const field of FIELDS) if (!input[field]) wrong[field] = peopleWords[REQUIRED[field]];
    if (input.email && !EMAIL.test(input.email)) wrong.email = peopleWords[INVALID.email];
    setErrors(wrong);
    if (Object.keys(wrong).length) return focusFirst(wrong);
    onStart();
    send.mutate(input);
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        submit();
      }}
    >
      <div ref={message} tabIndex={-1} className="outline-none">
        {/* Always rendered, so a screen reader announces it (OP-444). */}
        <div role="status">
          <InviteSent send={send} />
        </div>
        <InviteFailed
          send={send}
          onView={empty}
          onRetry={
            unchanged
              ? () => {
                  // The button goes with the message.
                  message.current?.focus();
                  submit();
                }
              : undefined
          }
        />
      </div>
      {FIELDS.map((field) => (
        <div key={field} className="flex flex-col gap-2">
          <label htmlFor={`${ids}-${field}`} className="text-sm font-medium">
            {peopleWords[LABEL[field]]}
          </label>
          <Input
            ref={(input) => {
              inputs.current[field] = input;
            }}
            id={`${ids}-${field}`}
            type={field === "email" ? "email" : "text"}
            autoComplete="off"
            value={typed[field]}
            readOnly={send.isPending}
            aria-invalid={errors[field] ? true : undefined}
            aria-describedby={errors[field] ? `${ids}-${field}-error` : undefined}
            onChange={(event) => {
              type({ ...typed, [field]: event.target.value });
              if (errors[field]) setErrors({ ...errors, [field]: undefined });
            }}
          />
          {/* Always rendered and never hidden, so a screen reader announces it when it appears (OP-444). */}
          <p id={`${ids}-${field}-error`} aria-live="polite" className="text-sm text-destructive">
            {errors[field]}
          </p>
        </div>
      ))}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {peopleWords["invite.close"]}
          </Button>
        </DialogClose>
        <Button type="submit" aria-busy={send.isPending || undefined} {...off(busy)}>
          {send.isPending ? peopleWords["invite.busy"] : peopleWords["invite.submit"]}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The refusals with words of their own, by code: I6 to I9. Only I9 names the contact. */
const REFUSED = {
  "already-member": "invite.exists",
  "already-invited": "invite.already",
  "member-deactivated": "invite.deactivated",
  "email-unavailable": "invite.taken",
} as const;

/** The last invite went (I4). */
export function InviteSent({ send: { status, input } }: { send: Invite["send"] }) {
  if (status !== "success") return null;
  return (
    <div className="text-sm">
      <p className="font-medium wrap-anywhere">{fill(peopleWords["invite.done"], { email: input?.email ?? "" })}</p>
      <p>{peopleWords["invite.done.body"]}</p>
    </div>
  );
}

/** Or it didn't, or may not have (I5 to I11). */
function InviteFailed({
  send: { error, input },
  onView,
  onRetry,
}: {
  send: Invite["send"];
  onView: () => void;
  onRetry: (() => void) | undefined;
}) {
  const email = input?.email ?? "";
  if (!error || Object.keys(refusedFields(error)).length) return null;
  const again = onRetry && { onRetry };
  if (error.code === "email-not-sent")
    return <Notice error={error} title={peopleWords["invite.unsent.title"]} body={peopleWords["invite.unsent.body"]} contact {...again} />;
  if (error.code in REFUSED) {
    const words = REFUSED[error.code as keyof typeof REFUSED];
    // I6 and I8 say whose the email is.
    const { personId } = (error.problem ?? {}) as { personId?: string };
    return (
      <>
        <Notice
          error={error}
          title={fill(peopleWords[`${words}.title`], { email })}
          body={peopleWords[`${words}.body`]}
          contact={error.code === "email-unavailable"}
        />
        {personId && (
          <Link to="/organisation/people/$id" params={{ id: personId }} className="text-sm underline underline-offset-4" onClick={onView}>
            {peopleWords["invite.view"]}
          </Link>
        )}
      </>
    );
  }
  // Any 504, from the service or from something in front of it: the invite may have gone.
  if (error.status === 504) return <Notice error={error} body={peopleWords["invite.unsure"]} {...again} />;
  return <ProblemState error={error} onRetry={onRetry} />;
}
