import { useEffect, useId, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useColleagues, useHolders, useMe, useShareExample, useUnshareExample, type ApiError, type Etag, type Example } from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { canRetry, messageFor } from "@/messages/catalogue";
import { conflictWords } from "@/messages/conflict-words";
import { ContactLine } from "@/messages/contact";
import { shareWords } from "@/messages/share-words";
import { fill, words } from "@/messages/words";
import { off, phase } from "@/lib/busy";
import { labelOf, toColleagues } from "./colleagues";
import { ConflictNotice, inConflict, useReportFailure, type ChangeTracker } from "./conflict";
import { Name, NOBODY, PersonSearch, type Field } from "./person-search";
import { DetailsLine } from "./problem-state";

// The Share dialog (design/share-by-name.md; the ids in the comments are its states): find a colleague by name and
// share on top, who has access underneath. It stays open after a change, so the result shows in the list.

/**
 * People whose removal failed or timed out, by id. They may still have access although the list has lost them, so
 * their row stays until a removal works, or a share does ("shared") and the list shows them again.
 */
export type Kept = Record<string, "failed" | "shared">;
const without = (kept: Kept, user: string): Kept => Object.fromEntries(Object.entries(kept).filter(([id]) => id !== user));

/** N13: the service refuses the person, whoever that is by now. */
const refusesPerson = (error: ApiError) => error.status === 400 && error.errors.some((e) => e.pointer === "/user");

/** L11, L12: the colleague may or may not have lost access, which is all the flow's own words claim. */
const unsettled = (error: ApiError) => error.code === "authz-unavailable" || error.code === "deadline-exceeded";

export function ShareDialog({
  example,
  etag,
  tracker,
  kept,
  setKept,
  onMissing,
}: {
  example: Example;
  etag: Etag;
  tracker?: ChangeTracker | undefined;
  /** Held by the page, because it outlives the dialog. */
  kept: Kept;
  setKept: Dispatch<SetStateAction<Kept>>;
  /** N18: the list's read found no example. */
  onMissing: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [field, setField] = useState(NOBODY);
  // The version the person is acting on: the one on the page when the dialog opened, then the one each change
  // answered. A background refetch doesn't move it, so somebody else's change still shows as a conflict (AF-20).
  const [seen, setSeen] = useState(etag);
  const settled = (next: Etag) => {
    setSeen(next);
    tracker?.closed();
  };
  const clearChoice = (user: string) => setField((now) => (now.chosen === user ? NOBODY : now));
  const share = useShareExample(
    (result, { user }) => {
      settled(result.etag);
      clearChoice(user);
      setKept((now) => (user in now ? { ...now, [user]: "shared" } : now));
    },
    (error, { user }) => {
      if (refusesPerson(error)) clearChoice(user);
    },
  );
  const removal = useUnshareExample(
    (result, { user }) => {
      settled(result.etag);
      setKept((now) => without(now, user));
    },
    (error, { user }) => {
      if (!inConflict(error) && error.status !== 404) setKept((now) => ({ ...now, [user]: "failed" }));
    },
  );
  useReportFailure(share.error, tracker);
  useReportFailure(removal.error, tracker);
  const busy = share.isPending || removal.isPending;

  // One change at a time, and one message: starting either clears the other. After a 412 the person has been told
  // of the change, so whatever they send next goes with the version read since.
  const send = (action: typeof share | typeof removal, user: string) => {
    if (busy) return;
    const sendWith = inConflict(share.error) || inConflict(removal.error) ? etag : seen;
    setSeen(sendWith);
    (action === share ? removal : share).reset();
    tracker?.sent();
    action.mutate({ id: example.id, etag: sendWith, user });
  };
  const start = () => {
    share.reset();
    removal.reset();
    setSeen(etag);
    tracker?.closed();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // A change still in flight goes on, and shows as busy if the dialog is opened again.
        if (!busy) {
          start();
          setField(NOBODY);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">{shareWords["share.submit"]}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{shareWords["share.heading"]}</DialogTitle>
        </DialogHeader>
        <ShareBody
          id={example.id}
          field={field}
          setField={setField}
          share={share}
          removal={removal}
          onShare={(user) => send(share, user)}
          onRemove={(user) => send(removal, user)}
          onCancelConflict={start}
          kept={kept}
          setKept={setKept}
          onMissing={onMissing}
        />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{shareWords["share.close"]}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Change = Pick<ReturnType<typeof useShareExample>, "status" | "isPending" | "error" | "retry"> & { input: { user: string } | undefined };

/** The dialog's two halves. Mounted while the dialog is open, so each opening reads the names and the list again. */
function ShareBody({
  id,
  field,
  setField,
  share,
  removal,
  onShare,
  onRemove,
  onCancelConflict,
  kept,
  setKept,
  onMissing,
}: {
  id: string;
  field: Field;
  setField: (field: Field) => void;
  share: Change;
  removal: Change;
  onShare: (user: string) => void;
  onRemove: (user: string) => void;
  onCancelConflict: () => void;
  kept: Kept;
  setKept: Dispatch<SetStateAction<Kept>>;
  onMissing: () => void;
}) {
  const me = useMe().data?.personId;
  const names = useColleagues();
  const list = useHolders(id);
  const namesAre = phase(names);
  const listIs = phase(list);
  const colleagues = useMemo(() => (namesAre === "loaded" && names.data ? toColleagues(names.data) : undefined), [namesAre, names.data]);
  const label = (user: string) => labelOf(colleagues, user);
  const holders = listIs === "loaded" ? list.data : undefined;
  const listed = useMemo(() => new Set(holders?.items.map((holder) => holder.user)), [holders]);
  const busy = share.isPending || removal.isPending;

  const [unchosen, setUnchosen] = useState(false);
  /** Whose removal is being asked about (L8). */
  const [asking, setAsking] = useState<string | null>(null);
  /** Whose question (L8), or whose Remove button after "Keep access", takes the focus: once, not each time the list shows. */
  const focusNext = useRef<string | null>(null);
  const takeFocus = (button: HTMLButtonElement | null, user: string) => {
    if (!button || focusNext.current !== user) return;
    focusNext.current = null;
    button.focus();
  };
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const ids = useId();

  const missing = list.error?.status === 404;
  useEffect(() => {
    if (missing) onMissing();
  }, [missing, onMissing]);

  const back = !list.isFetching && Object.keys(kept).find((user) => kept[user] === "shared" && listed.has(user));
  useEffect(() => {
    if (back) setKept((now) => without(now, back));
  }, [back, setKept]);

  // A removal that ends takes its buttons away. The focus goes to the heading its message is under.
  const removing = removal.isPending ? removal.input?.user : undefined;
  const wasRemoving = useRef(removing);
  useEffect(() => {
    if (wasRemoving.current && !removing && !inConflict(removal.error)) heading.current?.focus();
    wasRemoving.current = removing;
  }, [removing, removal.error]);

  const submit = () => {
    setUnchosen(field.chosen === null);
    if (field.chosen !== null) onShare(field.chosen);
  };

  // A failure is about the person it was sent for: with someone else in the field it is out of sight.
  const shareError = share.error && (share.input?.user === field.chosen || refusesPerson(share.error)) ? share.error : null;
  const shared = share.status === "success" ? share.input?.user : undefined;
  // N12. A kept row is already in the list below, so the words would be wrong.
  const later = shared !== undefined && holders && !holders.more && !list.isFetching && !listed.has(shared) && !(shared in kept);

  const owners = new Set(holders?.items.filter((holder) => holder.relation === "owner").map((holder) => holder.user));
  const others = [...new Set([...listed, ...Object.keys(kept), ...(removing !== undefined ? [removing] : [])])].filter((user) => !owners.has(user)).sort((a, b) => label(a).localeCompare(label(b)));
  const idsShown = namesAre === "failed" || (colleagues?.more && [...owners, ...others].some((user) => !colleagues.byId.has(user)));

  return (
    <>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <PersonSearch
          label={shareWords["share.search"]}
          field={field}
          setField={setField}
          nameOf={label}
          input={input}
          colleagues={colleagues}
          loading={namesAre === "loading"}
          refuse={(user) => (user === me ? shareWords["share.results.you"] : listed.has(user) ? shareWords["share.results.has-access"] : undefined)}
          unchosen={unchosen}
          setUnchosen={setUnchosen}
        >
          {!inConflict(shareError) && (
            <Button type="submit" aria-busy={share.isPending || undefined} {...off(busy)}>
              {share.isPending ? shareWords["share.busy"] : shareWords["share.submit"]}
            </Button>
          )}
        </PersonSearch>
        {namesAre === "failed" && names.error && (
          <Failed
            error={names.error}
            title={shareWords["share.names-failed.title"]}
            body={shareWords["share.names-failed.body"]}
            onRetry={() => {
              void names.refetch();
              input.current?.focus();
            }}
          />
        )}

        {shareError &&
          (inConflict(shareError) ? (
            <Conflict
              body={fill(conflictWords["conflict.body.share"], { id: label(field.chosen!) })}
              anyway={conflictWords["conflict.shareAnyway"]}
              onAnyway={() => {
                submit();
                input.current?.focus();
              }}
              onCancel={() => {
                onCancelConflict();
                input.current?.focus();
              }}
            />
          ) : refusesPerson(shareError) ? (
            <Failed
              error={shareError}
              title={fill(shareWords["share.refused.title"], { person: label(share.input!.user) })}
              body={shareWords["share.refused.body"]}
            />
          ) : (
            shareError.status !== 404 && (
              <Failed
                error={shareError}
                onRetry={
                  canRetry(shareError)
                    ? () => {
                        submit();
                        input.current?.focus();
                      }
                    : undefined
                }
              />
            )
          ))}
        <p role="status" className="text-sm">
          {shared !== undefined && fill(shareWords["share.done"], { person: label(shared) })}
          {later && ` ${shareWords["share.done.later"]}`}
        </p>
      </form>

      <section aria-labelledby={`${ids}-holders`} className="flex flex-col gap-2 border-t pt-4">
        <h3 ref={heading} id={`${ids}-holders`} tabIndex={-1} className="font-medium outline-none">
          {shareWords["holders.heading"]}
        </h3>
        <p role="status" className="text-sm">
          {removal.status === "success" && removal.input && fill(shareWords["unshare.done"], { person: label(removal.input.user) })}
          {/* The row that would say so is hidden with the list. */}
          {removing && listIs === "failed" && shareWords["unshare.busy"]}
        </p>
        {removal.error &&
          removal.input &&
          (inConflict(removal.error) ? (
            <Conflict
              body={fill(conflictWords["conflict.body.unshare"], { id: label(removal.input.user) })}
              anyway={conflictWords["conflict.removeAnyway"]}
              onAnyway={() => onRemove(removal.input!.user)}
              onCancel={() => {
                onCancelConflict();
                heading.current?.focus();
              }}
            />
          ) : (
            removal.error.status !== 404 && (
              <Failed
                error={removal.error}
                {...(unsettled(removal.error) && { title: fill(shareWords["unshare.failed"], { person: label(removal.input.user) }), body: null })}
                onRetry={
                  canRetry(removal.error)
                    ? () => {
                        onRemove(removal.input!.user);
                        heading.current?.focus();
                      }
                    : undefined
                }
              />
            )
          ))}

        {listIs === "failed" && list.error && !missing ? (
          <Failed
            error={list.error}
            title={shareWords["holders.failed.title"]}
            body={shareWords["holders.failed.body"]}
            onRetry={() => {
              void list.refetch();
              heading.current?.focus();
            }}
          />
        ) : !holders || namesAre === "loading" ? (
          <p role="status" className="text-sm">
            {shareWords["holders.loading"]}
          </p>
        ) : (
          <>
            {idsShown && <p className="text-sm">{shareWords["holders.ids"]}</p>}
            <ul className="flex flex-col divide-y">
              {[...owners].map((user) => (
                <li key={user} className="flex items-center justify-between gap-2 py-2">
                  <Name
                    label={user === me ? fill(shareWords["holders.you"], { person: label(user) }) : label(user)}
                    under={colleagues?.byId.get(user)?.under}
                  />
                  <span className="shrink-0 text-sm text-muted-foreground">{words["access.owner"]}</span>
                </li>
              ))}
              {others.map((user) => (
                <li key={user} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Name
                    label={label(user)}
                    under={
                      // Only a complete answer without them says they aren't a colleague (L6).
                      colleagues && !colleagues.more && !colleagues.byId.has(user)
                        ? shareWords["holders.inactive"]
                        : colleagues?.byId.get(user)?.under
                    }
                  />
                  {(removing ?? asking) === user ? (
                    <Ask
                      keepRef={(button) => takeFocus(button, user)}
                      text={fill(shareWords["unshare.ask"], { person: label(user) })}
                      busy={removing === user}
                      disabled={busy}
                      onRemove={() => {
                        setAsking(null);
                        onRemove(user);
                      }}
                      onKeep={() => {
                        focusNext.current = user;
                        setAsking(null);
                      }}
                    />
                  ) : (
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="text-sm text-muted-foreground">{shareWords["viewer.label"]}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        ref={(button: HTMLButtonElement | null) => takeFocus(button, user)}
                        aria-label={fill(shareWords["holders.remove.label"], { person: label(user) })}
                        {...off(busy)}
                        onClick={() => {
                          if (busy) return;
                          focusNext.current = user;
                          setAsking(user);
                        }}
                      >
                        {shareWords["holders.remove"]}
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {others.length === 0 && !holders.more && <p className="text-sm text-muted-foreground">{shareWords["holders.none"]}</p>}
            {holders.more && <p className="text-sm">{shareWords["holders.more"]}</p>}
          </>
        )}
      </section>
    </>
  );
}

/** L8 and L9, in the person's row. Pressing Remove puts the focus on the choice that changes nothing. */
function Ask({
  keepRef,
  text,
  busy,
  disabled,
  onRemove,
  onKeep,
}: {
  keepRef: (button: HTMLButtonElement | null) => void;
  text: string;
  busy: boolean;
  disabled: boolean;
  onRemove: () => void;
  onKeep: () => void;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex w-full flex-col gap-2 rounded-md bg-muted p-3">
      <p id={id} className="text-sm">
        {text}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" ref={keepRef} {...off(disabled)} onClick={() => !disabled && onKeep()}>
          {shareWords["unshare.keep"]}
        </Button>
        <Button type="button" size="sm" variant="destructive" aria-busy={busy || undefined} {...off(disabled)} onClick={() => !disabled && onRemove()}>
          {busy ? shareWords["unshare.busy"] : shareWords["unshare.submit"]}
        </Button>
      </div>
    </div>
  );
}

/** N16, L14. The panel takes the focus, on the choice that sends nothing. */
function Conflict({ body, anyway, onAnyway, onCancel }: { body: string; anyway: string; onAnyway: () => void; onCancel: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-md border p-3 text-sm">
      <ConflictNotice body={body} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" autoFocus onClick={onCancel}>
          {conflictWords["conflict.cancel"]}
        </Button>
        <Button type="button" size="sm" onClick={onAnyway}>
          {anyway}
        </Button>
      </div>
    </div>
  );
}

/** A failure inside the dialog: the flow's own words where it has them, else the catalogue row, then the contact and the details. */
function Failed({ error, title, body, onRetry }: { error: ApiError; title?: string; body?: ReactNode; onRetry?: (() => void) | undefined }) {
  const message = messageFor(error);
  return (
    <div role="alert" className="flex flex-col gap-2 text-sm">
      <p className="font-medium">{title ?? message.title}</p>
      {body !== null && <p>{body ?? message.body}</p>}
      <ContactLine message={message} />
      <DetailsLine error={error} />
      {onRetry && (
        <Button type="button" size="sm" className="self-start" variant="outline" onClick={onRetry}>
          {shareWords["share.retry"]}
        </Button>
      )}
    </div>
  );
}
