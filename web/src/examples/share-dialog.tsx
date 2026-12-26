import { useState, type ReactNode } from "react";
import { useShareExample, type ApiError, type Etag, type Example } from "@/api";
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
import { Input } from "@/components/ui/input";
import { canRetry, messageFor } from "@/messages/catalogue";
import { ContactLine } from "@/messages/contact";
import { conflictWords } from "@/messages/conflict-words";
import { shareWords } from "@/messages/share-words";
import { fill, words } from "@/messages/words";
import { toPersonId } from "./access";
import { inConflict, useReportFailure, type ChangeTracker } from "./conflict";

type PersonInput = { id: string; etag: Etag; user: string };

/** What the dialog needs from useShareExample or useUnshareExample. */
type PersonAction = {
  isPending: boolean;
  error: ApiError<PersonInput> | null;
  mutate: (input: PersonInput) => void;
  retry: () => void;
  reset: () => void;
};

/** A 400 `validation-failed` on the person id: `/user` for share, `/params/user` for unshare (S4, U6). */
const badPersonId = (error: ApiError | null) =>
  error?.code === "validation-failed" && error.errors.some((e) => e.pointer === "/user" || e.pointer === "/params/user");

// A failed share or unshare inside its dialog (design/flow-share.md, S6, U3 to
// U5): the catalogue row for the code, or the flow's own words where it has
// them, the details line, and the flow's Retry only when the answer allows it.
function Failed({ error, text, retryLabel, onRetry }: { error: ApiError; text?: string; retryLabel: string; onRetry: () => void }) {
  const message = messageFor(error);
  const instance = error.problem?.instance;
  return (
    <div role="alert" className="flex flex-col gap-2">
      {text ? (
        <p className="font-medium">{text}</p>
      ) : (
        <>
          <p className="font-medium">{message.title}</p>
          <p>{message.body}</p>
        </>
      )}
      <ContactLine message={message} />
      <p className="text-xs text-muted-foreground">
        <span>{fill(words["details.code"], { code: error.code })}</span>
        {instance && <span> · {fill(words["details.instance"], { instance })}</span>}
      </p>
      {canRetry(error) && (
        <Button className="self-start" variant="outline" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

// The dialog both Share and Remove access use (design/screens.md: Share, Remove
// access dialog): one Person id field, checked before sending; the ETag is the
// one seen when the dialog opened (AF-20); a failure keeps the typed id, and
// Retry, or the same id sent again, reuses the action's key and ETag (AF-21).
// A 412 asks again with the example read again (design/flow-conflict.md C4,
// C5): the id stays in the field, and the "anyway" button sends it with the
// current ETag and a new key. A 404 goes to the page's Deleted state (C6, C7).
export function PersonDialog({
  example,
  etag,
  useAction,
  done,
  onDone,
  trigger,
  heading,
  description,
  submitLabel,
  retryLabel,
  failedText,
  conflictBody,
  conflictSubmit,
  tracker,
}: {
  example: Example;
  etag: Etag;
  /** useShareExample or useUnshareExample. */
  useAction: (onSuccess: (result: unknown, input: PersonInput) => void) => PersonAction;
  /** The success words; `{id}` is the id as sent. */
  done: string;
  onDone: (notice: string) => void;
  trigger: string;
  heading: string;
  description: ReactNode;
  submitLabel: string;
  retryLabel: string;
  /** The flow's own words for a failure, by Problem code (U3). */
  failedText?: Record<string, string>;
  /** The flow-conflict body for a 412; `{id}` is the id as sent. */
  conflictBody: string;
  /** The flow-conflict button that sends it again. */
  conflictSubmit: string;
  tracker?: ChangeTracker | undefined;
}) {
  const [opened, setOpened] = useState<Etag | null>(null);
  const [typed, setTyped] = useState("");
  const [invalid, setInvalid] = useState(false);
  const action = useAction((_result, input) => {
    setOpened(null);
    tracker?.closed();
    onDone(fill(done, { id: input.user }));
  });
  const { error } = action;
  useReportFailure(error, tracker);
  const conflict = inConflict(error);
  const failed = error && !badPersonId(error) && !conflict && error.status !== 404 ? error : null;
  const showInvalid = invalid || badPersonId(error);
  const submit = () => {
    const user = toPersonId(typed);
    setInvalid(user === undefined);
    if (user === undefined || !opened) return;
    // The ETag the dialog was opened with, then the one each attempt was sent with.
    const sendWith = conflict ? etag : opened;
    if (!action.isPending) {
      setOpened(sendWith);
      tracker?.sent();
    }
    action.mutate({ id: example.id, etag: sendWith, user });
  };
  return (
    <Dialog
      open={opened !== null}
      onOpenChange={(next) => {
        action.reset();
        setTyped("");
        setInvalid(false);
        if (!next) tracker?.closed();
        setOpened(next ? etag : null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">{trigger}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{conflict ? conflictWords["conflict.heading"] : heading}</DialogTitle>
          <DialogDescription asChild>
            <div className="flex flex-col gap-1">
              {conflict ? fill(conflictBody, { id: error?.intended?.user ?? typed }) : description}
            </div>
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="flex flex-col gap-2">
            <label htmlFor="person-id" className="text-sm font-medium">
              {shareWords["share.field"]}
            </label>
            <Input
              id="person-id"
              autoComplete="off"
              value={typed}
              aria-invalid={showInvalid || undefined}
              aria-describedby={showInvalid ? "person-id-error" : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
                setInvalid(false);
              }}
            />
            {/* Always rendered and never hidden, so a screen reader announces an error when it appears (OP-444). */}
            <p id="person-id-error" aria-live="polite" className="text-sm text-destructive">
              {showInvalid ? shareWords["share.invalid"] : null}
            </p>
          </div>
          {failed && <Failed error={failed} text={failedText?.[failed.code]} retryLabel={retryLabel} onRetry={action.retry} />}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {conflict ? conflictWords["conflict.cancel"] : shareWords["share.cancel"]}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={action.isPending} aria-busy={action.isPending || undefined}>
              {action.isPending ? words["action.busy"] : conflict ? conflictSubmit : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Share (design/flow-share.md, S2 to S10; AF-14). On success the dialog closes
// and the page shows `share.done` with the id as sent.
export function ShareDialog({
  example,
  etag,
  onDone,
  tracker,
}: {
  example: Example;
  etag: Etag;
  onDone: (notice: string) => void;
  tracker?: ChangeTracker;
}) {
  return (
    <PersonDialog
      example={example}
      etag={etag}
      useAction={useShareExample}
      done={shareWords["share.done"]}
      onDone={onDone}
      trigger={shareWords["share.submit"]}
      heading={shareWords["share.heading"]}
      description={
        <>
          <span>{shareWords["share.hint.copy"]}</span>
          <span>{shareWords["share.hint.check"]}</span>
        </>
      }
      submitLabel={shareWords["share.submit"]}
      retryLabel={shareWords["share.retry"]}
      conflictBody={conflictWords["conflict.body.share"]}
      conflictSubmit={conflictWords["conflict.shareAnyway"]}
      tracker={tracker}
    />
  );
}
